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

import {
	createConsentSession,
	createSessionClock,
	SUPPORTED_SEMANTICS,
} from '@inth/sdk/session';
import type {
	ConsentSession as SdkConsentSession,
	ConsentSessionOptions,
} from '@inth/sdk/session';

import { isProduction } from '../native/client';
import { getNativeInth } from '../native/module';
import { registerDiagnostics } from './diagnostics';
import type { NativeGateSink } from './native-gate-state';
import { connectNativeGate } from './native-gate-state';
import { createProcessLocks } from './process-locks';
import { rootSessionDraft } from './session-draft';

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
	 * module's `setSessionGateState`. A binary without it cannot gate
	 * contract 2 before JavaScript starts, so the session stays on
	 * contract 1 there. `null` sends nothing and runs contract 2 anyway. A
	 * session with a `testContext` never writes the native module.
	 */
	readonly nativeGate?: NativeGateSink | null;
	/** Start the session at once (default). With `false`, the provider starts it. */
	readonly autoStart?: boolean;
}

/** The session, with the stop for its native gate updates. */
export type NativeConsentSession = SdkConsentSession & {
	/** Stop handing the native core gate state. */
	readonly disconnectNativeGate: () => void;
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
	'Inth: this native build has no setSessionGateState, so it cannot gate contract 2 before JavaScript starts. The session stays on contract 1. Rebuild the app with a native core that supports contract 2.';

const UNCLEARABLE =
	'Inth: this native build has no clearSessionGateState, so the contract-2 gate state it stored stays after the session fell back to contract 1. Rebuild the app with a native core that supports clearing it.';

interface GateModule {
	setSessionGateState?: unknown;
	clearSessionGateState?: unknown;
}

/** One sink per native module, so every session's writes to it go in one order. */
const sinks = new WeakMap<object, NativeGateSink>();

/**
 * The native module's `setSessionGateState`, with `clearSessionGateState`
 * as `clear` when it has one, or `null` when the binary cannot take it.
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
		storage: rest.storage ?? null,
		storageEvents: null,
		writeV3Projection: false,
	});
	if (rest.onDiagnostic !== undefined) {
		registerDiagnostics(session, rest.onDiagnostic);
	}
	const begin = session.start;
	let started: Promise<void> | null = null;
	session.start = () => {
		started ??= begin();
		return started;
	};
	// One draft for `set`, `useControl().set` and the stock surfaces' hooks,
	// so `session.save()` commits what any of them staged, and only that.
	const saveExplicit = session.save;
	session.set = (control, value) => {
		rootSessionDraft(session).set(control, value);
	};
	session.save = (saveOptions = {}) =>
		saveOptions.draft === undefined
			? rootSessionDraft(session).save(saveOptions)
			: saveExplicit(saveOptions);
	const test =
		typeof rest.testContext === 'string' && rest.testContext.length > 0;
	let sink: NativeGateSink | null = nativeGate ?? null;
	if (nativeGate === undefined && !test) {
		sink = nativeSink();
		if (sink === null) {
			holdOnContractOne(session);
			rest.onDiagnostic?.('native-gate-unsupported', UNSUPPORTED);
			if (!isProduction()) {
				console.error(UNSUPPORTED);
			}
		}
	}
	const disconnectNativeGate =
		sink === null
			? () => undefined
			: connectNativeGate(
					session,
					sink,
					() => ({
						clockOffsetMs: clock.nowMs() - clock.wallMs(),
						now: clock.now(),
						semantics: SUPPORTED_SEMANTICS,
					}),
					{
						report: (failure) => {
							rest.onDiagnostic?.('native-gate-write-failed', failure);
						},
						reportUnclearable: () => {
							rest.onDiagnostic?.('native-gate-clear-unsupported', UNCLEARABLE);
							if (!isProduction()) {
								console.error(UNCLEARABLE);
							}
						},
					}
				);
	if (autoStart) {
		void session.start();
	}
	return Object.assign(session, { disconnectNativeGate });
};
