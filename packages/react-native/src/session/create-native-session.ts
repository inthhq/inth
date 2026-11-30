/**
 * The contract-2 consent session on React Native.
 *
 * This is `@inth/sdk/session` itself, unforked, running in Hermes with the
 * engine from `@inth/policy-packs`. What differs from a browser is only what
 * the session is handed: in-process locks instead of `navigator.locks`, an
 * app store instead of `localStorage`, no cookie, no IndexedDB, no storage
 * events and no GPC. After every change the session's gate state goes to the
 * native core for its pre-JS gate.
 */

import { createFSM, runFSM } from '@inth/sdk/runtime/fsm';
import {
	createConsentSession,
	createSessionClock,
	SUPPORTED_SEMANTICS,
} from '@inth/sdk/session';
import type {
	ConsentSession as SdkConsentSession,
	ConsentSessionOptions,
} from '@inth/sdk/session';
import { AppState } from 'react-native';

import { isProduction } from '../native/create-consent-client';
import { getNativeInth } from '../native/get-native-inth';
import { registerDiagnostics } from './diagnostics';
import type { NativeGateContext, NativeGateSink } from './native-gate-state';
import {
	buildNativeGateState,
	connectNativeGate,
	writeNativeGateOnce,
} from './native-gate-state';
import { createProcessLocks } from './process-locks';
import { rootSessionDraft } from './session-draft';
import { wordingFormatterChanged } from './session-text';

/** Options for {@link createNativeConsentSession}. */
export interface NativeConsentSessionOptions extends Omit<
	ConsentSessionOptions,
	| 'contract'
	| 'cookie'
	| 'indexedDB'
	| 'locks'
	| 'pause'
	| 'storageEvents'
	| 'v3StorageKey'
	| 'writeV3Projection'
> {
	/**
	 * Where the gate state goes after every change. Default: the native
	 * module's `setSessionGateState`, with its `clearSessionGateState`. A
	 * binary without both cannot gate contract 2 before JavaScript starts,
	 * nor clear that gate on contract 1, so the session stays
	 * on contract 1 there; one with only `setSessionGateState` is handed a
	 * closed state (`policy: null`) once, so no contract-2 state an earlier
	 * build stored holds a gate open. `null` sends nothing and runs
	 * contract 2 anyway. A session with a `testContext` never writes the
	 * native module.
	 */
	readonly nativeGate?: NativeGateSink | null;
	/** Start the session at once (default). With `false`, the provider starts it. */
	readonly autoStart?: boolean;
}

/** The session, with the stop for its native gate updates. */
export type NativeConsentSession = SdkConsentSession & {
	/** Stop handing the native core gate state. */
	readonly disconnectNativeGate: () => void;
	/**
	 * Load `formatMessage` from `@inth/sdk/message` and format wording slots
	 * with it from then on. The stock settings surfaces call it when they
	 * first open; until it loads, slots use plain `{name}` substitution. A
	 * failed load reports `wording-formatter-unavailable` and is tried again
	 * on the next call.
	 */
	readonly loadWordingFormatter: () => Promise<void>;
};

const warned = new Set<string>();
const warnOnce = function warnOnce(message: string): void {
	if (isProduction() || warned.has(message)) {
		return;
	}
	warned.add(message);
	console.warn(message);
};

const UNSUPPORTED =
	'Inth: this native build lacks setSessionGateState or clearSessionGateState, so it cannot gate contract 2 before JavaScript starts and clear that gate again. The session stays on contract 1. Rebuild the app with a native core that supports contract 2.';

const UNCLEARABLE =
	'Inth: this native build has no clearSessionGateState, so the contract-2 gate state it stored stays after the session fell back to contract 1. Rebuild the app with a native core that supports clearing it.';

interface GateModule {
	setSessionGateState?: unknown;
	clearSessionGateState?: unknown;
}

/** One sink per native module, so every session's writes to it go in one order. */
const sinks = new WeakMap<object, NativeGateSink>();

/**
 * The native module's `setSessionGateState` with its `clearSessionGateState`
 * as `clear`; `set` alone when the binary has only the first, `null` when it
 * has neither.
 */
const nativeSink = function nativeSink(): NativeGateSink | null {
	let nativeModule: GateModule;
	try {
		nativeModule = getNativeInth() as GateModule;
	} catch {
		return null;
	}
	const write = nativeModule.setSessionGateState;
	if (typeof write !== 'function') {
		return null;
	}
	const known = sinks.get(nativeModule);
	if (known !== undefined) {
		return known;
	}
	const clear = nativeModule.clearSessionGateState;
	const set = (state: string) =>
		write.call(nativeModule, state) as void | Promise<void>;
	const sink: NativeGateSink =
		typeof clear === 'function'
			? Object.assign(set, {
					clear: () => clear.call(nativeModule) as void | Promise<void>,
				})
			: set;
	sinks.set(nativeModule, sink);
	return sink;
};

/**
 * Hand native the gate state of a session that never starts: its state
 * before any policy, in which every gate reads closed.
 */
const writeClosed = function writeClosed(
	sink: NativeGateSink,
	session: SdkConsentSession,
	context: NativeGateContext,
	onDiagnostic: ConsentSessionOptions['onDiagnostic']
): () => void {
	return writeNativeGateOnce(sink, buildNativeGateState(session, context), {
		report: (failure) => {
			onDiagnostic?.('native-gate-write-failed', failure);
		},
	});
};

/**
 * Load the ICU formatter once, through an `import()` so it stays out of the
 * bundle's first load.
 */
const wordingLoader = function wordingLoader(
	session: SdkConsentSession,
	onDiagnostic: ConsentSessionOptions['onDiagnostic']
): () => Promise<void> {
	let loading: Promise<void> | null = null;
	const load = async function load(): Promise<void> {
		try {
			const { formatMessage } = await import('@inth/sdk/message');
			session.setWordingFormatter(formatMessage);
		} catch (error) {
			loading = null;
			onDiagnostic?.('wording-formatter-unavailable', error);
		}
	};
	return function loadWordingFormatter() {
		loading ??= load();
		return loading;
	};
};

/**
 * Where start-up stands, on top of the session's own phase.
 *
 * - `idle`: `start()` was not called.
 * - `starting`: start-up runs; every `start()` meanwhile waits for it.
 * - `started`: start-up ended with a session that is not failed; a later
 *   `start()` returns at once.
 * - `failed`: start-up ended failed, such as a first `/init` sent offline.
 *   `start()` runs it again, and so does the app coming back to the
 *   foreground, which is when a phone has usually found its network again.
 * - `disposed`: terminal.
 */
type StartPhase = 'idle' | 'starting' | 'started' | 'failed' | 'disposed';

type StartEvent =
	| { readonly type: 'start' }
	| { readonly type: 'started' }
	| { readonly type: 'failed' }
	| { readonly type: 'dispose' };

const startLogic = createFSM<
	Record<string, never>,
	StartEvent,
	Record<StartPhase, unknown>
>({
	context: {},
	initial: 'idle',
	states: {
		disposed: {},
		failed: {
			on: { dispose: { target: 'disposed' }, start: { target: 'starting' } },
		},
		idle: {
			on: { dispose: { target: 'disposed' }, start: { target: 'starting' } },
		},
		started: { on: { dispose: { target: 'disposed' } } },
		starting: {
			on: {
				dispose: { target: 'disposed' },
				failed: { target: 'failed' },
				started: { target: 'started' },
			},
		},
	},
});

/**
 * Run `session`'s start-up through {@link StartPhase}.
 *
 * @param session - The session whose `start` it wraps.
 * @returns The wrapped `start`, and the stop for its foreground retry.
 */
const startMachine = function startMachine(session: SdkConsentSession): {
	readonly start: () => Promise<void>;
	readonly dispose: () => void;
} {
	const begin = session.start.bind(session);
	let attempt: Promise<void> = Promise.resolve();
	const holder: { send?: (event: StartEvent) => void } = {};
	const machine = runFSM(startLogic, {
		failed: (_snapshot, scope) => {
			const subscription = AppState.addEventListener('change', (next) => {
				if (next === 'active') {
					holder.send?.({ type: 'start' });
				}
			});
			scope.onExit(() => {
				subscription.remove();
			});
		},
		starting: (_snapshot, scope) => {
			attempt = (async () => {
				let failed = false;
				try {
					await begin();
					failed = session.status === 'failed';
				} catch {
					failed = true;
				}
				if (scope.active) {
					holder.send?.({ type: failed ? 'failed' : 'started' });
				}
			})();
		},
	});
	holder.send = machine.send;
	return {
		dispose() {
			machine.send({ type: 'dispose' });
		},
		start() {
			machine.send({ type: 'start' });
			return attempt;
		},
	};
};

/** Keep `session` on contract 1: it never starts, so nothing reads it. */
const holdOnContractOne = function holdOnContractOne(
	session: SdkConsentSession
): void {
	Object.defineProperty(session, 'contract', { get: () => 1 as const });
	session.start = () => Promise.resolve();
};

/**
 * Create the contract-2 consent session for a React Native app.
 *
 * Pass it to `<InthProvider session={session}>`; the hooks and the stock
 * components then read and record through it. Contract 1 stays the default:
 * without a session nothing here runs.
 *
 * @example
 * ```ts
 * import AsyncStorage from '@react-native-async-storage/async-storage';
 * import {
 * 	createHydratedSessionStore,
 * 	createNativeConsentSession,
 * } from '@inth/react-native/session';
 *
 * const session = createNativeConsentSession({
 * 	backendURL: 'https://example.inth.app',
 * 	storage: await createHydratedSessionStore(AsyncStorage),
 * });
 * ```
 *
 * @param options - Backend, storage, subject and the session's other options.
 * @returns The session, started unless `autoStart` is `false`.
 */
export const createNativeConsentSession = function createNativeConsentSession(
	options: NativeConsentSessionOptions
): NativeConsentSession {
	const { autoStart = true, nativeGate, ...rest } = options;
	if (rest.storage === undefined) {
		warnOnce(
			'Inth: the consent session has no storage, so its record and queued acts live in memory and are lost when the app closes. Pass `storage`, for example createHydratedSessionStore(AsyncStorage).'
		);
	}
	const clock = rest.clock ?? createSessionClock();
	const session = createConsentSession({
		readGpc: () => false,
		...rest,
		clock,
		contract: 2,
		cookie: null,
		indexedDB: null,
		locks: createProcessLocks(),
		property: rest.property ?? null,
		storage: rest.storage ?? null,
		storageEvents: null,
		writeV3Projection: false,
	});
	if (rest.onDiagnostic !== undefined) {
		registerDiagnostics(session, rest.onDiagnostic);
	}
	const startUp = startMachine(session);
	session.start = startUp.start;
	const dispose = session.dispose.bind(session);
	session.dispose = () => {
		startUp.dispose();
		dispose();
	};
	// One draft for `set`, `useControl().set` and the stock surfaces' hooks,
	// so `session.save()` commits what any of them staged, and only that.
	const canSaveExplicit = session.canSave;
	const saveExplicit = session.save;
	session.set = (control, value) => {
		rootSessionDraft(session).set(control, value);
	};
	session.canSave = (saveOptions = {}) =>
		saveOptions.draft === undefined
			? rootSessionDraft(session).canSave(saveOptions)
			: canSaveExplicit(saveOptions);
	session.save = (saveOptions = {}) =>
		saveOptions.draft === undefined
			? rootSessionDraft(session).save(saveOptions)
			: saveExplicit(saveOptions);
	const setFormatter = session.setWordingFormatter;
	session.setWordingFormatter = (format) => {
		wordingFormatterChanged(session);
		setFormatter(format);
	};
	const test =
		typeof rest.testContext === 'string' && rest.testContext.length > 0;
	let sink: NativeGateSink | null = nativeGate ?? null;
	const context = () => ({
		clockOffsetMs: clock.nowMs() - clock.wallMs(),
		now: clock.now(),
		semantics: SUPPORTED_SEMANTICS,
	});
	let stopClosed = (): void => undefined;
	if (nativeGate === undefined && !test) {
		const native = nativeSink();
		sink = native?.clear === undefined ? null : native;
		if (sink === null) {
			holdOnContractOne(session);
			if (native !== null) {
				stopClosed = writeClosed(native, session, context(), rest.onDiagnostic);
			}
			rest.onDiagnostic?.('native-gate-unsupported', UNSUPPORTED);
			if (!isProduction()) {
				console.error(UNSUPPORTED);
			}
		}
	}
	const disconnectNativeGate =
		sink === null
			? stopClosed
			: connectNativeGate(session, sink, context, {
					report: (failure) => {
						rest.onDiagnostic?.('native-gate-write-failed', failure);
					},
					reportUnclearable: () => {
						rest.onDiagnostic?.('native-gate-clear-unsupported', UNCLEARABLE);
						if (!isProduction()) {
							console.error(UNCLEARABLE);
						}
					},
				});
	if (autoStart) {
		void session.start();
	}
	return Object.assign(session, {
		disconnectNativeGate,
		loadWordingFormatter: wordingLoader(session, rest.onDiagnostic),
	});
};
