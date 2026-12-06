/**
 * The SvelteKit `InthProvider`'s runtime in the browser before the policies
 * session engine chunk has loaded.
 *
 * Hydrates from the server's `SerializedFirstPaint` boot data so the DOM,
 * banner visibility, container, wording, and gates match the server HTML with
 * zero flash and zero hydration mismatch. Loads `deferred/engine.ts` according
 * to `scheduleDeferredEngine` (immediately when `!boot.d`, or after priority
 * images / interaction / timeout when `boot.d === 1`), then attaches the live
 * policies session kernel and notifies subscribers so `ProviderView` binds the
 * live `ConsentSession`.
 *
 * @packageDocumentation
 * @internal
 */

import { allConsentNames } from '@inth/sdk/engine';
import type {
	ConsentExperiment,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
} from '@inth/sdk/engine';
import type {
	ConsentProviderRuntime,
	ConsentRuntimeIABHandle,
	ConsentRuntimeUpdate,
} from '@inth/sdk/runtime';
import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
import { createStandInKernel } from '@inth/sdk/runtime/stand-in-kernel';

import type { SerializedFirstPaint } from '../first-paint.model';
import type { ProviderOptionsInput } from '../resolve-provider-options';
import type { RootBoot } from './consent-boot.model';
import {
	DIALOG_ROOT,
	scheduleDeferredEngine,
} from './schedule-deferred-engine';

/** The engine as the deferred runtime takes it over. @internal */
export interface LoadedEngine {
	runtime: ConsentProviderRuntime;
	updateOptions: (next: ConsentRuntimeUpdate) => ConsentRuntimeUpdate;
}

/** Builds the live policies session engine. @internal */
export type EngineFactory = () => LoadedEngine;

/** @internal */
export interface DeferredRuntimeOptions {
	/** The first-paint boot the server rendered the page with. */
	boot: RootBoot;
	/** The root's current options. */
	options: () => ProviderOptionsInput;
	loadEngine: () => Promise<EngineFactory>;
	/** Decides when the engine loads. A test seam. */
	schedule?: typeof scheduleDeferredEngine;
}

/** The runtime `InthProvider` renders, and whether the engine is in. @internal */
export interface DeferredRuntime extends ConsentProviderRuntime {
	/** Resolves with the engine once it has attached, `undefined` if it failed. */
	readonly ready: Promise<ConsentProviderRuntime | undefined>;
}

const DIALOG_SHOWN_MS = 3000;

type AnyFunction = (...args: unknown[]) => unknown;

const OPEN_GATE = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: [] as const,
});

const buildFirstPaintSnapshot = function buildFirstPaintSnapshot(
	firstPaint: SerializedFirstPaint
): ConsentSnapshot {
	const openSet = new Set<string>(firstPaint.payload.open);
	const effectivePermissions = Object.fromEntries(
		allConsentNames.map((name) => [name, openSet.has(`purpose:${name}`)])
	) as ConsentState;
	const gates = new Map(firstPaint.payload.open.map((key) => [key, OPEN_GATE]));
	const { firstLayer } = firstPaint;
	const promptRequirement =
		firstLayer === 'none'
			? { kind: 'none' as const }
			: { kind: firstLayer, reason: 'missing' as const };
	return {
		activeUI: firstLayer === 'none' ? 'none' : 'banner',
		branding: firstPaint.payload.branding ?? firstPaint.init.branding ?? 'inth',
		codeServices: null,
		consentCategories: [...allConsentNames],
		contract: 2,
		effectivePermissions,
		evaluatedAt: firstPaint.now,
		evaluationPolicy: {
			choice: { fingerprint: '' },
			choiceScope: [...allConsentNames],
			notice: { fingerprint: '' },
		} as unknown as ConsentSnapshot['evaluationPolicy'],
		experiment: firstPaint.experiment ?? null,
		experimentPending: false,
		explicitChoice: null,
		firstLayer,
		gates: gates as unknown as ConsentSnapshot['gates'],
		hosting: 'hosted',
		iab: null,
		iabVendorCheck: null,
		location: null,
		model: 'policies',
		nextDeadline: firstPaint.payload.nextChangeAt
			? Date.parse(firstPaint.payload.nextChangeAt)
			: null,
		noticeDismissal: null,
		optOut: null,
		overrides: firstPaint.overrides ?? {},
		policy: null,
		policyPending: false,
		policyRule: {
			id: firstPaint.init.policy.hash,
			model: 'policies',
			prompt: firstLayer,
			rights: [],
			scope: [...allConsentNames],
			scopeMode: 'permissive',
		} as unknown as ConsentSnapshot['policyRule'],
		privacySignals: {
			gpc: {
				active: firstPaint.payload.gpc,
				detected: firstPaint.payload.gpc,
			},
		},
		promptRequirement,
		registration: firstPaint.init.resolution.registration,
		resolution: {
			policy: null,
			status: 'pending',
		} as unknown as ConsentSnapshot['resolution'],
		restrictions: {},
		revision: 0,
		session: null,
		signals: { gpc: firstPaint.payload.gpc },
		subject: null,
		translations: {
			language: firstPaint.init.wording.language,
			translations: {},
		},
		user: null,
		vendorChoice: null,
		vendors: null,
		wording: firstPaint.init.wording,
	} as unknown as ConsentSnapshot;
};

/** Longest the engine waits for its session before attaching anyway. */
const SESSION_SETTLE_MS = 5000;

/**
 * Resolves once the runtime's policy and session are no longer pending, or
 * after {@link SESSION_SETTLE_MS}. Follows the runtime's current kernel: an
 * option change can swap it (`enabled: false`, a streamed experiment).
 */
const sessionSettled = (runtime: ConsentProviderRuntime): Promise<void> => {
	const settled = () => {
		const snapshot = runtime.kernel.getSnapshot();
		return (
			!snapshot.policyPending &&
			(snapshot.externalPermissions !== undefined ||
				(snapshot.session !== null &&
					snapshot.session !== undefined &&
					snapshot.session.status !== 'pending'))
		);
	};
	if (settled()) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const wait: {
			timer?: ReturnType<typeof setTimeout>;
			stopKernel?: () => void;
			stopRuntime?: () => void;
		} = {};
		const done = () => {
			clearTimeout(wait.timer);
			wait.stopKernel?.();
			wait.stopRuntime?.();
			resolve();
		};
		const check = () => {
			if (settled()) {
				done();
			}
		};
		const watchKernel = () => {
			wait.stopKernel?.();
			wait.stopKernel = runtime.kernel.subscribe(check);
		};
		wait.timer = setTimeout(done, SESSION_SETTLE_MS);
		wait.stopRuntime = runtime.subscribe(() => {
			watchKernel();
			check();
		});
		watchKernel();
	});
};

/**
 * Creates the deferred session runtime. Render it like the engine's runtime:
 * the provider calls `start()` once mounted.
 *
 * @internal
 */
export const createDeferredRuntime = function createDeferredRuntime(
	options: DeferredRuntimeOptions
): DeferredRuntime {
	const { boot } = options;
	const defer = boot.d === 1;
	let requestEngine: () => void = () => undefined;

	const handle = createStandInKernel({
		requestEngine: () => requestEngine(),
		snapshot: buildFirstPaintSnapshot(boot.f),
		webMCP: options.options().webMCP,
	});
	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};

	let engine: LoadedEngine | undefined;
	// Built but not yet attached: commands keep waiting on `loading` until the
	// session has settled and the engine becomes `engine`.
	let building: LoadedEngine | undefined;
	let mounted = false;
	let active = true;
	let stopSchedule: (() => void) | undefined;
	let stopDialogWatch: (() => void) | undefined;

	let settleReady: (runtime: ConsentProviderRuntime | undefined) => void = () =>
		undefined;
	const ready = new Promise<ConsentProviderRuntime | undefined>((resolve) => {
		settleReady = resolve;
	});
	let loading: Promise<ConsentProviderRuntime | undefined> | undefined;

	const buildEngine = async (): Promise<ConsentProviderRuntime | undefined> => {
		const create = await options.loadEngine();
		if (!active) {
			return undefined;
		}
		const loaded = create();
		building = loaded;
		const { runtime } = loaded;
		if (mounted) {
			runtime.start();
			// A command made before the engine runs as soon as it attaches.
			// Attach once the session can answer it, as the React deferred
			// root does, or a save finds no banner yet and is refused.
			await sessionSettled(runtime);
			if (!active) {
				return undefined;
			}
		}
		engine = loaded;
		building = undefined;
		handle.attach(runtime.kernel);
		stopDialogWatch?.();
		runtime.subscribe(notify);
		notify();
		return runtime;
	};

	const attachEngine = async (): Promise<
		ConsentProviderRuntime | undefined
	> => {
		try {
			return await buildEngine();
		} catch (error) {
			console.error('[inth] The consent engine failed to load.', error);
			if (handle.attached()) {
				return engine?.runtime;
			}
			const built = engine ?? building;
			engine = undefined;
			building = undefined;
			try {
				built?.runtime.dispose();
			} catch {
				// Half built: nothing more to undo.
			}
			loading = undefined;
			if (typeof document !== 'undefined') {
				document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
			}
			handle.fail(error);
			return undefined;
		}
	};

	const loadEngine = (): Promise<ConsentProviderRuntime | undefined> => {
		if (engine) {
			return Promise.resolve(engine.runtime);
		}
		if (!loading) {
			const attempt = attachEngine();
			loading = attempt;
			// oxlint-disable-next-line promise/prefer-await-to-then -- `attachEngine` never rejects.
			void attempt.then(settleReady);
		}
		return loading;
	};
	requestEngine = () => {
		void loadEngine();
	};

	const later = function later<Result>(
		run: (runtime: ConsentProviderRuntime) => Result
	): Promise<Awaited<Result> | undefined> {
		if (engine) {
			return Promise.resolve(run(engine.runtime)) as Promise<Awaited<Result>>;
		}
		// oxlint-disable-next-line promise/prefer-await-to-then -- Runs once attached.
		return loadEngine().then((runtime) =>
			runtime ? run(runtime) : undefined
		) as Promise<Awaited<Result> | undefined>;
	};

	const watchDialog = (): (() => void) => {
		let frame = 0;
		const unsubscribe = handle.kernel.subscribe((snapshot) => {
			if (snapshot.activeUI !== 'dialog' || frame || handle.attached()) {
				return;
			}
			const deadline = Date.now() + DIALOG_SHOWN_MS;
			const check = (): void => {
				if (document.querySelector(DIALOG_ROOT) || Date.now() > deadline) {
					frame = 0;
					requestEngine();
					return;
				}
				frame = requestAnimationFrame(check);
			};
			frame = requestAnimationFrame(check);
		});
		return () => {
			unsubscribe();
			cancelAnimationFrame(frame);
		};
	};

	const earlyIAB = new Proxy({} as ConsentRuntimeIABHandle, {
		get(_target, key) {
			if (typeof key !== 'string' || key === 'then') {
				return undefined;
			}
			return (...args: unknown[]) =>
				later((runtime) =>
					(runtime.iab as unknown as Record<string, AnyFunction> | null)?.[
						key
					]?.(...args)
				);
		},
	});

	const forward =
		<Name extends keyof ConsentProviderRuntime>(name: Name) =>
		(...args: unknown[]) => {
			void later((runtime) =>
				(runtime[name] as unknown as AnyFunction)(...args)
			);
		};

	const deferred: DeferredRuntime = {
		clearRecords: forward('clearRecords'),
		get consentCategories() {
			return engine ? engine.runtime.consentCategories : [...allConsentNames];
		},
		dispose() {
			active = false;
			stopSchedule?.();
			stopDialogWatch?.();
			handle.dispose();
			engine?.runtime.dispose();
			building?.runtime.dispose();
			listeners.clear();
		},
		get enabled() {
			return engine
				? engine.runtime.enabled
				: options.options().enabled !== false;
		},
		get experiment(): ConsentExperiment | undefined {
			return engine ? engine.runtime.experiment : options.options().experiment;
		},
		get iab() {
			if (engine) {
				return engine.runtime.iab;
			}
			return boot.f.init.policy.adapters.some((a) => a.kind === 'iab-tcf')
				? earlyIAB
				: null;
		},
		identify: async (user) => {
			await later((runtime) => runtime.identify(user));
		},
		get kernel(): ConsentKernel {
			return engine ? engine.runtime.kernel : handle.kernel;
		},
		processIframes: forward('processIframes'),
		ready,
		reconcileStorage: () => engine?.runtime.reconcileStorage() ?? false,
		reinit: async () => {
			await later((runtime) => runtime.reinit());
		},
		get scripts() {
			return engine
				? engine.runtime.scripts
				: (options.options().scripts ?? []);
		},
		setConsentCategories: forward('setConsentCategories'),
		setEnabled: forward('setEnabled'),
		setLanguage: forward('setLanguage'),
		setOverrides: forward('setOverrides'),
		start() {
			if (mounted || !active) {
				return;
			}
			mounted = true;
			engine?.runtime.start();
			if (engine) {
				return;
			}
			stopDialogWatch = watchDialog();
			if (!defer) {
				requestEngine();
				return;
			}
			stopSchedule = (options.schedule ?? scheduleDeferredEngine)(() => {
				requestEngine();
			});
		},
		get started() {
			return mounted;
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		syncUserConsent() {
			throw new Error(
				'@inth/svelte: `userConsent` / `syncUserConsent()` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
			);
		},
		async update(next) {
			// An engine still waiting for its session takes the new options too;
			// it read the old ones when it was built.
			const target = engine ?? building;
			if (target) {
				await target.runtime.update(target.updateOptions(next));
			}
		},
	};
	return deferred;
};
