/**
 * The Vue side of the policies session runtime.
 *
 * `@inth/sdk/runtime/session`'s `createSessionRuntimeWith` owns the session
 * kernel, legacy v3/c15t one-time read, script loader, network/iframe
 * blockers, session IAB (`createSessionIAB`), session GPP (`createSessionGPP`),
 * callbacks and revocation reload. This module turns the Vue / Nuxt config
 * into session runtime options, exposes the kernel and folded
 * `SessionSurface` to components as Vue refs, and handles SSR first-paint
 * projection via `projectFirstPaint`.
 */
import { IABUnavailableError, watchRevocationReload } from '@inth/sdk/engine';
import type { ConsentSnapshot, KernelIABState } from '@inth/sdk/engine';
import { createIframeBlocker } from '@inth/sdk/modules/iframe-blocker';
import type {
	Script,
	ScriptLoaderHandle,
} from '@inth/sdk/modules/script-loader';
import { createWindowDebug } from '@inth/sdk/modules/window-debug';
import {
	createLazyIABFactory,
	isIABConfigured,
	lazyRuntimeModule,
	mountRuntimeIAB,
} from '@inth/sdk/runtime';
import type {
	ConsentRuntime,
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
	GPPModuleLoader,
} from '@inth/sdk/runtime';
import { onDemandRuntimeModules } from '@inth/sdk/runtime/on-demand';
import { createSessionRuntimeWith } from '@inth/sdk/runtime/session';
import type { SessionRuntimeModules } from '@inth/sdk/runtime/session';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import type { FirstPaintPayload } from '@inth/sdk/server';
import {
	acceptedSessionExperiment,
	assertRemovedOptionsAbsent,
	getKernelSession,
	isSessionIABPolicy,
	onKernelSession,
	territoryOf,
	wakeKernelSession,
} from '@inth/sdk/session';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { createHeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import { computed, shallowRef } from 'vue';

import { createDeferredFirstPaintHandover } from './deferred-first-paint-handover';
import {
	reuseDisplayData,
	snapshotToDisplayData,
	toKernelActiveUI,
	toVueActiveUI,
} from './display-data.model';
import type { VueConsentDisplayData } from './display-data.model';
import { pickAllowedInitHeaders } from './init-headers.model';
import { resolveSessionContract } from './modes.model';
import { supersedePendingIABSave } from './save-session-iab';
import { createVueSurfaceAdapter } from './session-adapter';
import {
	applyFirstPaintToSnapshot,
	createFirstPaintSurface,
} from './session-first-paint.model';
import { sessionParts } from './session-parts';
import type { SessionSurface, VueConsentSession } from './session-surface';
import type {
	VueConsentContextOptions,
	VueConsentKernelContext,
	VueIABHost,
} from './vue-consent-kernel-context.model';
import { withRegisteredScripts } from './with-registered-scripts';

const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

/** Whether a session snapshot's resolved policy enables the `iab-tcf` adapter. */
export const sessionPolicyNeedsIAB = function sessionPolicyNeedsIAB(
	snapshot: Pick<ConsentSnapshot, 'externalPermissions' | 'policy'>
): boolean {
	return (
		snapshot.externalPermissions === undefined && isSessionIABPolicy(snapshot)
	);
};

/**
 * Mount the session IAB CMP (`createSessionIAB`) while the resolved policy
 * carries an `iab-tcf` adapter. A visitor whose policy has no `iab-tcf`
 * adapter gets no `__tcfapi`, and the IAB chunk never downloads.
 */
const mountIABUnderSessionPolicy: NonNullable<
	ConsentRuntimeModules['mountIAB']
> = (options) => {
	let unmount: (() => void) | null = null;
	let mounted = false;
	const sync = () => {
		const snapshot = options.kernel.getSnapshot();
		const wantsIab =
			sessionPolicyNeedsIAB(snapshot) ||
			(snapshot.policy === null && options.iab.gvl !== undefined);
		if (wantsIab === mounted) {
			return;
		}
		unmount?.();
		unmount = null;
		mounted = wantsIab;
		if (wantsIab) {
			unmount = mountRuntimeIAB(options);
		}
	};
	sync();
	const unsubscribe = options.kernel.subscribe(sync);
	return () => {
		unsubscribe();
		unmount?.();
		unmount = null;
	};
};

/**
 * Loads `createSessionGPP` from `@inth/sdk/iab/gpp`, only when `gpp` is set.
 */
const loadSessionGPP: GPPModuleLoader = async () => {
	const { createSessionGPP } = await import('@inth/sdk/iab/gpp');
	return { createGPP: createSessionGPP };
};

const IAB_UNAVAILABLE_FIX: Record<VueIABHost, string> = {
	nuxt: 'Set `inth: { iab: {} }` in nuxt.config.ts, or `iab: { cmpId }` when your backend sends no CMP ID',
	vue: 'Pass `iab` to the Inth plugin, such as `app.use(inth, { iab: {} })`',
};

/**
 * The error a Vue or Nuxt app raises for a policy with an `iab-tcf` adapter
 * when `iab` is not configured.
 *
 * @internal
 */
export const createIABUnavailableError = function createIABUnavailableError(
	host: VueIABHost
): IABUnavailableError {
	return new IABUnavailableError('`iab` is not set', IAB_UNAVAILABLE_FIX[host]);
};

const throwUncaught = function throwUncaught(error: unknown): never {
	throw error;
};

interface IABGuard {
	isUnavailable: (snapshot: ConsentSnapshot) => boolean;
	error: () => IABUnavailableError;
	check: (snapshot: ConsentSnapshot) => void;
}

const createIABGuard = function createIABGuard(
	lacksIAB: boolean,
	options: Pick<VueConsentContextOptions, 'host' | 'onIABUnavailable'>
): IABGuard {
	const host = options.host ?? 'vue';
	const report = options.onIABUnavailable ?? throwUncaught;
	const isUnavailable = (snapshot: ConsentSnapshot) =>
		lacksIAB && sessionPolicyNeedsIAB(snapshot);
	const error = () => createIABUnavailableError(host);
	let reported = false;
	return {
		check(snapshot) {
			if (reported || !isUnavailable(snapshot)) {
				return;
			}
			reported = true;
			const failure = error();
			queueMicrotask(() => report(failure));
		},
		error,
		isUnavailable,
	};
};

/**
 * Build the policies session runtime for a Vue or Nuxt app, or wrap a
 * borrowed runtime, and expose its kernel, reactive IAB store state, and
 * folded `SessionSurface` as Vue refs.
 *
 * SSR-safe: construction touches no storage and no DOM. Call
 * {@link VueConsentKernelContext.start} in the browser (after hydration when
 * there is server markup) and {@link VueConsentKernelContext.dispose} when
 * the app unmounts.
 *
 * @throws {IABUnavailableError} When the starting first-paint snapshot already
 * enables `iab-tcf` and `iab` is not set.
 */
export const createVueConsentKernelContext =
	// oxlint-disable-next-line complexity, max-lines-per-function, max-statements -- One runtime, its refs, folded session controller, and lifecycle.
	function createVueConsentKernelContext(
		options: VueConsentContextOptions
	): VueConsentKernelContext {
		const { config } = options;
		const pkg = options.host === 'nuxt' ? '@inth/nuxt' : '@inth/vue';
		assertRemovedOptionsAbsent(config, pkg);
		assertRemovedOptionsAbsent(options, pkg);

		const borrowed = options.runtime;
		let owned: ConsentRuntime | undefined;
		let ownedLoader: ScriptLoaderHandle | null = null;
		let kernelRef: ConsentRuntime['kernel'] | undefined;

		if (!borrowed) {
			const mergedOverrides =
				options.firstPaint?.overrides || config.overrides
					? { ...options.firstPaint?.overrides, ...config.overrides }
					: undefined;
			const headers = pickAllowedInitHeaders(options.headers ?? {});
			const resolved = resolveSessionContract({
				consentSource: config.consentSource,
				contract: config.contract,
				enabled: config.enabled,
				fetch: options.fetch,
				headers: Object.keys(headers).length > 0 ? headers : undefined,
				initialInit: options.firstPaint?.init,
				mode: options.mode,
				onIdentityTokenExpired: config.onIdentityTokenExpired,
				overrides: mergedOverrides,
				pkg,
				projectUrl: options.projectUrl,
				testingContext: {
					getTerritory: () => {
						const ov = kernelRef?.getSnapshot().overrides ?? mergedOverrides;
						return territoryOf(ov?.country, ov?.region);
					},
					iab: isIABConfigured(config.iab),
				},
				useGeneratedProjectUrl: options.useGeneratedProjectUrl,
			});

			const createIAB = isIABConfigured(config.iab)
				? createLazyIABFactory(async () => {
						const { createSessionIAB } = await import('@inth/sdk/iab');
						return { createIAB: createSessionIAB };
					}).create
				: undefined;

			const { holdScriptLoader } = options;
			const createLoader = holdScriptLoader
				? lazyRuntimeModule(async () => {
						await holdScriptLoader;
						return onDemandRuntimeModules.createScriptLoader;
					})
				: onDemandRuntimeModules.createScriptLoader;
			const modules: SessionRuntimeModules = {
				...onDemandRuntimeModules,
				createIframeBlocker,
				createScriptLoader: (loaderOptions) => {
					const handle = createLoader(loaderOptions);
					ownedLoader = handle;
					return handle;
				},
				createWindowDebug,
				mountIAB: mountIABUnderSessionPolicy,
				watchRevocationReload,
			};

			owned = createSessionRuntimeWith(
				{
					callbacks: config.callbacks,
					clearOnRevocation: config.clearOnRevocation,
					consentCategories: config.consentCategories,
					consentSource: config.consentSource,
					contract: resolved.contract,
					createIAB,
					enabled: config.enabled,
					// A definition the session refuses would throw at `app.use`.
					experiment: acceptedSessionExperiment(config.experiment, '@inth/vue'),
					experimentalScriptRegistry: config.experimentalScriptRegistry,
					firstPaint: options.firstPaint
						? {
								...options.firstPaint.payload,
								surface:
									options.firstPaint.payload.surface ??
									({
										envelope: options.firstPaint.envelope,
									} as unknown as FirstPaintPayload['surface']),
							}
						: undefined,
					gpp: config.gpp,
					i18n: (config as { i18n?: ConsentRuntimeOptions['i18n'] }).i18n,
					iab: config.iab,
					iframeBlocker: config.iframeBlocker,
					loadGPP: loadSessionGPP,
					networkBlocker: config.networkBlocker,
					nonce: config.nonce,
					overrides: mergedOverrides,
					pkg,
					presentation: config.presentation,
					projectUrl: config.consentSource ? undefined : resolved.projectUrl,
					reloadOnConsentRevoked: config.reloadOnConsentRevoked,
					remoteScripts: config.remoteScripts,
					scripts: config.scripts,
					storageConfig: config.storageConfig,
					theme: config.theme,
					user: config.user,
					vendors: config.vendors,
					webMCP: config.webMCP,
				},
				modules
			);
			kernelRef = owned.kernel;
		}

		const runtime: ConsentRuntime = borrowed ?? (owned as ConsentRuntime);
		const { kernel } = runtime;
		kernelRef = kernel;

		const iabGuard = createIABGuard(
			Boolean(owned) && !isIABConfigured(config.iab),
			options
		);

		const initialSnapshot = options.firstPaint
			? applyFirstPaintToSnapshot(kernel.getSnapshot(), options.firstPaint)
			: kernel.getSnapshot();

		if (iabGuard.isUnavailable(initialSnapshot)) {
			owned?.dispose();
			throw iabGuard.error();
		}

		const snapshot = shallowRef(initialSnapshot);
		const iabUnavailable = computed(() =>
			iabGuard.isUnavailable(snapshot.value)
		);

		const iab = shallowRef(runtime.iab ?? undefined);
		const iabState = shallowRef<Readonly<KernelIABState> | null>(
			iab.value?.getState?.() ?? null
		);
		let unsubscribeIabStore: (() => void) | null = null;
		const followIabStore = () => {
			unsubscribeIabStore?.();
			unsubscribeIabStore =
				iab.value?.subscribe?.(() => {
					iabState.value = iab.value?.getState?.() ?? null;
				}) ?? null;
			iabState.value = iab.value?.getState?.() ?? null;
		};
		followIabStore();
		const unsubscribeIab = runtime.subscribe(() => {
			iab.value = runtime.iab ?? undefined;
			followIabStore();
		});

		const init = computed<VueConsentDisplayData | undefined>((previous) => {
			const liveSession = getKernelSession(kernel);
			const territory =
				liveSession?.view?.resolution?.place?.territory ??
				options.firstPaint?.init.resolution?.place?.territory;
			return reuseDisplayData(
				snapshotToDisplayData(snapshot.value, iabState.value, territory),
				previous
			);
		});

		let activeController: SurfaceController | null = null;
		let unsubscribeController: (() => void) | null = null;

		const activeUI = computed<ConsentActiveUI>({
			get: () => toVueActiveUI(snapshot.value.activeUI),
			set: (value) => {
				supersedePendingIABSave(kernel);
				showConsentSurface(kernel, toKernelActiveUI(value));
			},
		});
		const storedConsent = computed(() => snapshot.value.explicitChoice);

		// -- Folded SessionSurface -------------------------------------------
		const host: SurfaceHost = {
			closeSettings: () => {
				activeUI.value = null;
			},
			openSettings: () => {
				activeUI.value = 'dialog';
			},
		};

		let current = config;

		const firstPaintSurface = options.firstPaint
			? createFirstPaintSurface(options.firstPaint, initialSnapshot)
			: null;
		// A right pressed on the first paint records nothing there: it waits
		// for the live session's envelope.
		const heldRights = createHeldRightPresses({
			onHold: () => {
				void wakeKernelSession(kernel);
			},
		});
		const firstPaintProjected = firstPaintSurface
			? heldRights.holdOn(firstPaintSurface.state)
			: null;
		const firstPaintInert = firstPaintSurface
			? {
					controller: firstPaintSurface.controller,
					session: firstPaintSurface.session,
				}
			: null;

		const sessionRef = shallowRef<VueConsentSession | null>(null);
		const controllerState = shallowRef<SurfaceState | null>(null);
		const promptPending = shallowRef(false);

		const syncBannerWithKernel = () => {
			const state = controllerState.value;
			const currentSnapshot = kernel.getSnapshot();
			if (!state || sessionPolicyNeedsIAB(currentSnapshot)) {
				return;
			}
			const shown = currentSnapshot.activeUI ?? 'none';
			const bannerOpen = state.banner !== null;
			if (bannerOpen && shown === 'none') {
				showConsentSurface(kernel, 'banner');
			} else if (!bannerOpen && shown === 'banner') {
				showConsentSurface(kernel, 'none');
			}
		};

		const isControllerSession = (value: unknown): value is VueConsentSession =>
			typeof value === 'object' &&
			value !== null &&
			typeof (value as { capture?: unknown }).capture === 'function' &&
			typeof (value as { slotText?: unknown }).slotText === 'function' &&
			Array.isArray(
				(value as { pendingOptBackIns?: unknown }).pendingOptBackIns
			);

		let active = true;
		let attachSession: (live: unknown) => void = () => undefined;
		const firstPaintHandover = createDeferredFirstPaintHandover({
			firstPaintInert,
			firstPaintProjected,
			getActiveController: () => activeController,
			host,
			kernel,
			onAttachLive: (live) => {
				if (active) {
					attachSession(live);
				}
			},
			parts: sessionParts,
		});

		const commitControllerState = (state: SurfaceState) => {
			controllerState.value = state;
			heldRights.replay(state);
			if (activeController && state.envelope) {
				firstPaintHandover.drainOnto(activeController);
			}
		};

		const attachSessionController = (live: unknown) => {
			if (!active || !isControllerSession(live) || sessionRef.value === live) {
				return;
			}
			unsubscribeController?.();
			unsubscribeController = null;
			activeController?.dispose();
			activeController = null;

			const controller = createSurfaceController(live, {
				adapter: createVueSurfaceAdapter(),
			});
			activeController = controller;
			sessionRef.value = live;
			if (kernel.getSnapshot().activeUI === 'dialog') {
				controller.settingsOpened();
			}
			commitControllerState(controller.getState());
			if (typeof document !== 'undefined') {
				unsubscribeController = controller.subscribe(() => {
					commitControllerState(controller.getState());
					syncBannerWithKernel();
				});
				commitControllerState(controller.getState());
			}
		};
		attachSession = attachSessionController;

		const existingSession = getKernelSession(kernel);
		if (existingSession) {
			attachSessionController(existingSession as unknown as VueConsentSession);
		}
		const unsubscribeSessionBridge = onKernelSession(kernel, (live) => {
			if (firstPaintHandover.isRecording()) {
				firstPaintHandover.holdSession(live as unknown as VueConsentSession);
			} else {
				attachSessionController(live as unknown as VueConsentSession);
			}
			const overriddenLanguage = kernel.getSnapshot().overrides.language;
			if (
				overriddenLanguage &&
				overriddenLanguage !== config.overrides?.language
			) {
				void live.setLanguage(overriddenLanguage);
			}
		});

		const sessionSurface = computed<SessionSurface | null>(() => {
			const liveSession = sessionRef.value;
			const liveState = controllerState.value;
			if (
				liveSession &&
				activeController &&
				liveState &&
				(liveState.envelope !== null || !firstPaintProjected)
			) {
				return {
					...liveState,
					controller: activeController,
					host,
					openSettings: host.openSettings,
					parts: sessionParts,
					session: liveSession,
				};
			}
			return firstPaintHandover.surface.value;
		});

		const unsubscribe = kernel.subscribe((next) => {
			// Keep the first-paint snapshot while the session is still pending
			// its initial `/init` so hydration never flashes back to closed gates.
			if (
				options.firstPaint &&
				next.policy === null &&
				next.policyPending &&
				snapshot.value === initialSnapshot
			) {
				return;
			}
			const previousUI = snapshot.value.activeUI;
			snapshot.value = next;
			if (next.activeUI === 'dialog' && previousUI !== 'dialog') {
				activeController?.settingsOpened();
			} else if (previousUI === 'dialog' && next.activeUI !== 'dialog') {
				activeController?.closeSettings(NO_HOST);
			}
			iabGuard.check(next);
		});

		const registered = new Map<symbol, readonly Script[]>();
		let extraLoader: ScriptLoaderHandle | null = null;
		let extraLoading: Promise<void> | null = null;
		const allScripts = (): Script[] =>
			withRegisteredScripts(current, registered.values()).scripts ?? [];

		const applyScripts = (): void => {
			const scripts = allScripts();
			if (ownedLoader) {
				ownedLoader.updateScripts(scripts);
				return;
			}
			if (extraLoader) {
				extraLoader.updateScripts(scripts);
				return;
			}
			if (
				scripts.length === 0 ||
				extraLoading ||
				typeof window === 'undefined'
			) {
				return;
			}
			extraLoading = (async () => {
				try {
					const { createScriptLoader } =
						await import('@inth/sdk/modules/script-loader');
					if (!runtime.started) {
						await new Promise<void>((resolve) => {
							let stops: (() => void)[] = [];
							const check = () => {
								if (!(runtime.started || !active)) {
									return;
								}
								for (const stop of stops.splice(0)) {
									stop();
								}
								resolve();
							};
							const timer = setInterval(check, 50);
							stops = [
								kernel.subscribe(check),
								kernel.events.on('init:applied', check),
								() => clearInterval(timer),
							];
							check();
						});
					}
					await options.holdScriptLoader;
					if (!active) {
						return;
					}
					extraLoader = createScriptLoader({
						kernel,
						nonce: current.nonce,
						scripts: allScripts(),
					});
				} catch {
					extraLoading = null;
				}
			})();
		};

		return {
			activeUI,
			clearRecords: () => runtime.clearRecords(),
			dispose() {
				active = false;
				firstPaintHandover.dispose();
				unsubscribeSessionBridge();
				unsubscribeController?.();
				unsubscribeController = null;
				activeController?.dispose();
				activeController = null;
				firstPaintInert?.controller.dispose();
				unsubscribeIabStore?.();
				unsubscribeIabStore = null;
				unsubscribeIab();
				unsubscribe();
				extraLoader?.dispose();
				extraLoader = null;
				owned?.dispose();
			},
			experimentDefinition: owned ? owned.experiment : config.experiment,
			get firstPaintSurface() {
				return firstPaintHandover.surface.value;
			},
			get iab() {
				return iab.value;
			},
			set iab(handle) {
				iab.value = handle;
				followIabStore();
			},
			iabState,
			iabUnavailable,
			init,
			kernel,
			ownsKernel: Boolean(owned),
			promptPending,
			ready: Promise.resolve(),
			registerScripts(scripts) {
				const token = Symbol('registered scripts');
				registered.set(token, scripts);
				applyScripts();
				return {
					dispose: () => {
						if (registered.delete(token)) {
							applyScripts();
						}
					},
					update: (next) => {
						if (!registered.has(token)) {
							return;
						}
						registered.set(token, next);
						applyScripts();
					},
				};
			},
			runtime,
			session: sessionRef,
			sessionSurface,
			setLanguage(language) {
				runtime.setLanguage(language);
			},
			setOverrides(overrides) {
				runtime.setOverrides(overrides);
				if (typeof window !== 'undefined' && runtime.started) {
					void runtime.reinit();
				}
			},
			snapshot,
			start() {
				if (!owned || owned.started || !active) {
					return;
				}
				owned.start();
				if (registered.size > 0) {
					applyScripts();
				}
			},
			storedConsent,
			update(next) {
				const previous = current;
				current = next;
				if (
					JSON.stringify(next.consentCategories) !==
					JSON.stringify(previous.consentCategories)
				) {
					runtime.setConsentCategories(next.consentCategories);
				}
				if (
					JSON.stringify(next.overrides) !== JSON.stringify(previous.overrides)
				) {
					const overridePatch: Record<string, unknown> = {};
					if (previous.overrides) {
						for (const key of Object.keys(previous.overrides)) {
							if (
								next.overrides?.[key as keyof typeof previous.overrides] ===
								undefined
							) {
								overridePatch[key] = undefined;
							}
						}
					}
					if (next.overrides) {
						for (const [key, value] of Object.entries(next.overrides)) {
							overridePatch[key] = value;
						}
					}
					runtime.setOverrides(
						overridePatch as NonNullable<typeof next.overrides>
					);
					if (typeof window !== 'undefined' && runtime.started) {
						void runtime.reinit();
					}
				}
				if (next.user !== previous.user) {
					void runtime.identify(next.user);
				}
				applyScripts();
			},
		};
	};
