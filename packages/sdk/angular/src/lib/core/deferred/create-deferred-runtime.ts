/**
 * The runtime `ConsentManager` renders in the browser before the policies
 * session engine chunk has loaded.
 *
 * `provideInthServer()` puts the resolved `SessionFirstPaintBoot` in
 * `TransferState`. Before the engine chunk attaches, this runtime exposes a
 * stand-in kernel seeded from that first-paint snapshot (or a pending snapshot
 * without a server render) so hydration matches node-for-node and zero banner
 * flash occurs. When the engine chunk loads, it starts the policies session
 * runtime (`createSessionRuntimeWith`) and attaches its `SessionKernel`.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentExperiment, ConsentKernel } from '@inth/sdk/engine';
import type { ConsentRuntimeIABHandle } from '@inth/sdk/runtime';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
import { createStandInKernel } from '@inth/sdk/runtime/stand-in-kernel';
import {
	firstPaintGateView,
	firstPaintViewHas,
	isFirstPaintScriptOpen,
	RECORD_V4_KEY,
} from '@inth/sdk/session';
import { startPlainScripts } from '@inth/sdk/surface-actions/plain-scripts';
import {
	allConsentNames,
	hasGlobalPrivacyControlSignal,
	pendingBootSnapshot,
} from '@inth/sdk/surface-state';

import type { OwnedSessionRuntime } from '../create-owned-runtime';
import type { InthResolvedOptions } from '../inth-options';
import {
	bootToFirstPaintPayload,
	firstPaintToSnapshot,
} from '../session-first-paint';
import type { ConsentBoot } from './consent-boot.model';
import {
	DIALOG_ROOT,
	scheduleDeferredEngine,
} from './schedule-deferred-engine';

/** Builds the policies session engine runtime. @internal */
export type EngineFactory = () => OwnedSessionRuntime;

/** @internal */
export interface DeferredRuntimeOptions {
	/** The boot the server rendered the page with (or empty for client-only). */
	boot: ConsentBoot;
	/** The provider's current options. */
	options: () => InthResolvedOptions;
	loadEngine: () => Promise<EngineFactory>;
	/** Decides when the engine loads. A test seam. */
	schedule?: typeof scheduleDeferredEngine;
}

/** The runtime `ConsentManager` renders, and whether the engine is in. @internal */
export interface DeferredRuntime extends OwnedSessionRuntime {
	/** Resolves with the engine once it has attached, `undefined` if it failed. */
	readonly ready: Promise<OwnedSessionRuntime | undefined>;
	/** Loads the engine chunk now without starting it. */
	load: () => void;
	/** The engine's kernel once it has attached. */
	engineKernel: () => ConsentKernel | undefined;
}

const ENGINE_LIVE_OPTIONS = [
	'consentCategories',
	'enabled',
	'iframeBlocker',
	'networkBlocker',
	'overrides',
	'scripts',
	'user',
	'vendors',
] as const satisfies readonly (keyof InthResolvedOptions)[];

const DIALOG_SHOWN_MS = 3000;

type AnyFunction = (...args: unknown[]) => unknown;

const displayedCategoriesOf = (
	kernel: ConsentKernel
): OwnedSessionRuntime['consentCategories'] => {
	const snapshot = kernel.getSnapshot();
	const configured = snapshot.consentCategories;
	if (configured && configured.length > 0) {
		return allConsentNames.filter(
			(category) => category === 'necessary' || configured.includes(category)
		);
	}
	return [...allConsentNames];
};

const clearV4Storage = function clearV4Storage(): void {
	try {
		localStorage.removeItem(RECORD_V4_KEY);
	} catch {
		// Storage unavailable.
	}
	if (typeof document !== 'undefined') {
		document.cookie = `${RECORD_V4_KEY}=; Max-Age=0; Path=/`;
	}
};

/**
 * Creates the deferred runtime over a policies first-paint snapshot (or a
 * pending snapshot without a server render).
 *
 * @internal
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Cohesive deferred lifecycle and handover.
export const createDeferredRuntime = function createDeferredRuntime(
	options: DeferredRuntimeOptions
): DeferredRuntime {
	const { boot } = options;
	const defer = boot.d === 1;
	const initialOpts = options.options();
	const initialSnapshot = boot.fp
		? firstPaintToSnapshot(boot.fp, {
				consentCategories: initialOpts.consentCategories,
				overrides: initialOpts.overrides,
			})
		: Object.freeze({
				...pendingBootSnapshot({
					consentCategories: initialOpts.consentCategories,
					gpc:
						typeof navigator !== 'undefined' && hasGlobalPrivacyControlSignal(),
					overrides: initialOpts.overrides,
				}),
				contract: 2 as const,
				model: 'policies' as const,
			});

	let requestEngine: () => void = () => undefined;
	const handle = createStandInKernel({
		requestEngine: () => requestEngine(),
		snapshot: initialSnapshot,
		webMCP: initialOpts.webMCP,
	});
	const listeners = new Set<() => void>();
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};

	let engine: OwnedSessionRuntime | undefined;
	let applied: InthResolvedOptions = initialOpts;
	let mounted = false;
	let active = true;
	let stopSchedule: (() => void) | undefined;
	let stopDialogWatch: (() => void) | undefined;

	let settleReady: (runtime: OwnedSessionRuntime | undefined) => void = () =>
		undefined;
	const ready = new Promise<OwnedSessionRuntime | undefined>((resolve) => {
		settleReady = resolve;
	});
	let loading: Promise<OwnedSessionRuntime | undefined> | undefined;

	const buildEngine = async (): Promise<OwnedSessionRuntime | undefined> => {
		const create = await options.loadEngine();
		if (!active) {
			return undefined;
		}
		const runtime = create();
		engine = runtime;
		if (mounted) {
			runtime.start();
		}
		handle.attach(runtime.kernel);
		stopDialogWatch?.();
		runtime.subscribe(notify);
		notify();
		return runtime;
	};

	const attachEngine = async (): Promise<OwnedSessionRuntime | undefined> => {
		try {
			return await buildEngine();
		} catch (error) {
			console.error('[inth] The consent engine failed to load.', error);
			if (handle.attached()) {
				return engine;
			}
			const built = engine;
			engine = undefined;
			try {
				built?.dispose();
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

	const loadEngine = (): Promise<OwnedSessionRuntime | undefined> => {
		if (engine) {
			return Promise.resolve(engine);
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
		run: (runtime: OwnedSessionRuntime) => Result
	): Promise<Awaited<Result> | undefined> {
		if (engine) {
			return Promise.resolve(run(engine)) as Promise<Awaited<Result>>;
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
		<Name extends keyof OwnedSessionRuntime>(name: Name) =>
		(...args: unknown[]) => {
			void later((runtime) =>
				(runtime[name] as unknown as AnyFunction)(...args)
			);
		};

	const deferred: DeferredRuntime = {
		clearRecords() {
			if (!handle.attached()) {
				clearV4Storage();
				const current = options.options();
				handle.commit(
					Object.freeze({
						...pendingBootSnapshot({
							consentCategories: current.consentCategories,
							gpc: hasGlobalPrivacyControlSignal(),
							overrides: current.overrides,
						}),
						contract: 2 as const,
						model: 'policies' as const,
					}),
					[]
				);
			}
			void later((runtime) => runtime.clearRecords());
		},
		get consentCategories() {
			return engine
				? engine.consentCategories
				: displayedCategoriesOf(handle.kernel);
		},
		dispose() {
			active = false;
			stopSchedule?.();
			stopDialogWatch?.();
			handle.dispose();
			engine?.dispose();
			listeners.clear();
		},
		get enabled() {
			return engine ? engine.enabled : options.options().enabled !== false;
		},
		engineKernel: () => engine?.kernel,
		get experiment(): ConsentExperiment | undefined {
			return engine ? engine.experiment : boot.x;
		},
		get iab() {
			if (engine) {
				return engine.iab;
			}
			return handle.kernel
				.getSnapshot()
				.policy?.adapters?.some((a) => a.kind === 'iab-tcf')
				? earlyIAB
				: null;
		},
		identify: async (user) => {
			await later((runtime) => runtime.identify(user));
		},
		get kernel(): ConsentKernel {
			const current = engine?.kernel;
			return current && current !== handle.engine() ? current : handle.kernel;
		},
		load: () => requestEngine(),
		processIframes: forward('processIframes'),
		ready,
		reconcileStorage: () => engine?.reconcileStorage() ?? false,
		reinit: async () => {
			await later((runtime) => runtime.reinit());
		},
		get scripts() {
			return engine ? engine.scripts : (options.options().scripts ?? []);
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
			engine?.start();
			if (engine) {
				return;
			}
			stopDialogWatch = watchDialog();
			if (!defer) {
				requestEngine();
				return;
			}
			const current = handle.kernel.getSnapshot();
			if (current.activeUI === 'none' && boot.fp) {
				const { nonce, scripts } = options.options();
				if (scripts?.length) {
					const view = firstPaintGateView(bootToFirstPaintPayload(boot.fp));
					const runnable = scripts.filter((script) =>
						isFirstPaintScriptOpen(script, view)
					);
					if (runnable.length > 0) {
						startPlainScripts(
							runnable,
							{
								effectivePermissions: {
									analytics: firstPaintViewHas(view, 'analytics'),
									experience: firstPaintViewHas(view, 'experience'),
									functionality: firstPaintViewHas(view, 'functionality'),
									marketing: firstPaintViewHas(view, 'marketing'),
									necessary: firstPaintViewHas(view, 'necessary'),
								},
							},
							nonce
						);
					}
				}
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
				'@inth/angular: `userConsent` / `syncUserConsent()` has been removed. Use `readVerifiedState()` + `resolveFirstPaint()` (`firstPaintInput.state`) from "@inth/sdk/session" on the server, and `user: { externalId, identityToken }` on the client.'
			);
		},
		async update(next) {
			const previous = applied;
			applied = next;
			if (
				!engine &&
				mounted &&
				ENGINE_LIVE_OPTIONS.some((key) => previous[key] !== next[key])
			) {
				await later(() => undefined);
				if (!engine && applied === next) {
					applied = previous;
				}
			}
			if (engine) {
				await engine.update(applied);
			}
		},
	};
	return deferred;
};

/** Helper to import the engine chunk with retry on failure. @internal */
export const loadEngineChunk = () =>
	importChunk(
		() => import('./create-engine'),
		(module) => (typeof module.createEngine === 'function' ? module : undefined)
	);
