/**
 * The Solid side of the policies session runtime.
 *
 * `@inth/sdk/runtime/session`'s `createSessionRuntimeWith` owns the session
 * kernel, legacy v3/c15t one-time read, script loader, network/iframe
 * blockers, session IAB (`createSessionIAB`), session GPP (`createSessionGPP`),
 * callbacks and revocation reload. This module turns the provider's config
 * into session runtime options, exposes the kernel and folded
 * `SessionSurface` to components as signals, and handles the server
 * first-paint projection via `projectFirstPaint`.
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
import { createDomAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { createHeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import { createMemo, createSignal } from 'solid-js';

import { reuseDisplayData, snapshotToDisplayData } from './display-data.model';
import type { SolidConsentDisplayData } from './display-data.model';
import { pickAllowedInitHeaders } from './init-headers.model';
import { resolveSessionContract } from './modes.model';
import { supersedePendingIABSave } from './save-session-iab';
import {
	applyFirstPaintToSnapshot,
	createFirstPaintSurface,
} from './session-first-paint.model';
import type { SessionSurface, SolidConsentSession } from './session-surface';
import type {
	SolidConsentContext,
	SolidConsentContextOptions,
} from './solid-consent-context.model';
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

const IAB_UNAVAILABLE_FIX =
	'Pass `iab` to the provider, such as `<InthProvider options={{ iab: {} }}>`';

/**
 * The error a Solid app raises for a policy with an `iab-tcf` adapter
 * when `iab` is not configured.
 *
 * @internal
 */
export const createIABUnavailableError =
	function createIABUnavailableError(): IABUnavailableError {
		return new IABUnavailableError('`iab` is not set', IAB_UNAVAILABLE_FIX);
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
	options: Pick<SolidConsentContextOptions, 'onIABUnavailable'>
): IABGuard {
	const report = options.onIABUnavailable ?? throwUncaught;
	const isUnavailable = (snapshot: ConsentSnapshot) =>
		lacksIAB && sessionPolicyNeedsIAB(snapshot);
	const error = () => createIABUnavailableError();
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
 * Build the policies session runtime for a Solid app, or wrap a borrowed
 * runtime, and expose its kernel, IAB store state and folded
 * `SessionSurface` as signals.
 *
 * Safe in a server render: construction touches no storage and no DOM. Call
 * {@link SolidConsentContext.start} in the browser (after hydration when
 * there is server markup) and {@link SolidConsentContext.dispose} when the
 * provider is disposed.
 *
 * The signals are written from kernel subscriptions, outside any owner. A
 * few are also written while the context is built, inside the provider's
 * owner, so each takes `ownedWrite`.
 *
 * @throws {IABUnavailableError} When the starting first-paint snapshot already
 * enables `iab-tcf` and `iab` is not set.
 */
const OWNED_WRITE = { ownedWrite: true } as const;

export const createSolidConsentContext =
	// oxlint-disable-next-line complexity, max-lines-per-function, max-statements -- One runtime, its signals, folded session controller, and lifecycle.
	function createSolidConsentContext(
		options: SolidConsentContextOptions
	): SolidConsentContext {
		const { config } = options;
		const pkg = '@inth/solid';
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

			const modules: SessionRuntimeModules = {
				...onDemandRuntimeModules,
				createIframeBlocker,
				createScriptLoader: (loaderOptions) => {
					const handle =
						onDemandRuntimeModules.createScriptLoader(loaderOptions);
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
					// A definition the session refuses would throw while the provider renders.
					experiment: acceptedSessionExperiment(config.experiment, pkg),
					experimentalScriptRegistry: config.experimentalScriptRegistry,
					firstPaint: options.firstPaint?.payload,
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

		// The latest values, read by the subscriptions below. A signal read
		// right after its write still returns the committed value, so the
		// subscriptions keep their own copies.
		let latestSnapshot = initialSnapshot;
		let iabHandle = runtime.iab ?? undefined;

		const [snapshot, setSnapshot] = createSignal(initialSnapshot, OWNED_WRITE);
		const iabUnavailable = createMemo(() => iabGuard.isUnavailable(snapshot()));

		const [iab, setIab] = createSignal(iabHandle, OWNED_WRITE);
		const [iabState, setIabState] =
			createSignal<Readonly<KernelIABState> | null>(
				iabHandle?.getState?.() ?? null,
				OWNED_WRITE
			);
		let unsubscribeIabStore: (() => void) | null = null;
		const followIabStore = () => {
			unsubscribeIabStore?.();
			const handle = iabHandle;
			unsubscribeIabStore =
				handle?.subscribe?.(() => {
					setIabState(() => handle.getState?.() ?? null);
				}) ?? null;
		};
		// The signal already holds this handle's state. Writing it again here
		// would write a signal during a server render, which Solid forbids.
		followIabStore();
		const unsubscribeIab = runtime.subscribe(() => {
			iabHandle = runtime.iab ?? undefined;
			setIab(() => iabHandle);
			followIabStore();
			setIabState(() => iabHandle?.getState?.() ?? null);
		});

		const displayData = createMemo<SolidConsentDisplayData | undefined>(
			(previous) => {
				const liveSession = getKernelSession(kernel);
				const territory =
					liveSession?.view?.resolution?.place?.territory ??
					options.firstPaint?.init.resolution?.place?.territory;
				return reuseDisplayData(
					snapshotToDisplayData(snapshot(), iabState(), territory),
					previous
				);
			}
		);

		let activeController: SurfaceController | null = null;
		let unsubscribeController: (() => void) | null = null;

		// -- Folded SessionSurface -------------------------------------------
		const host: SurfaceHost = {
			closeSettings: () => {
				supersedePendingIABSave(kernel);
				showConsentSurface(kernel, 'none');
			},
			openSettings: () => {
				supersedePendingIABSave(kernel);
				showConsentSurface(kernel, 'dialog');
			},
		};

		let current = config;
		const [currentConfig, setCurrentConfig] = createSignal(config, OWNED_WRITE);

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

		let liveSession: SolidConsentSession | null = null;
		let liveState: SurfaceState | null = null;
		const [session, setSession] = createSignal<SolidConsentSession | null>(
			null,
			OWNED_WRITE
		);
		const [controllerState, setControllerState] =
			createSignal<SurfaceState | null>(null, OWNED_WRITE);
		const commitControllerState = (state: SurfaceState) => {
			liveState = state;
			setControllerState(() => state);
			heldRights.replay(state);
		};

		const [promptPending, setPromptPending] = createSignal(false, OWNED_WRITE);

		const syncBannerWithKernel = () => {
			const state = liveState;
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

		const isControllerSession = (
			value: unknown
		): value is SolidConsentSession =>
			typeof value === 'object' &&
			value !== null &&
			typeof (value as { capture?: unknown }).capture === 'function' &&
			typeof (value as { slotText?: unknown }).slotText === 'function' &&
			Array.isArray(
				(value as { pendingOptBackIns?: unknown }).pendingOptBackIns
			);

		const attachSessionController = (live: unknown) => {
			if (!isControllerSession(live) || liveSession === live) {
				return;
			}
			unsubscribeController?.();
			unsubscribeController = null;
			activeController?.dispose();
			activeController = null;

			// Solid renders real elements, so visibility, timers and the
			// viewport are the DOM adapter's.
			const controller = createSurfaceController(live, {
				adapter: createDomAdapter(),
			});
			activeController = controller;
			liveSession = live;
			setSession(() => live);
			commitControllerState(controller.getState());
			if (typeof document !== 'undefined') {
				unsubscribeController = controller.subscribe(() => {
					commitControllerState(controller.getState());
					syncBannerWithKernel();
				});
				commitControllerState(controller.getState());
			}
		};

		const existingSession = getKernelSession(kernel);
		if (existingSession) {
			attachSessionController(
				existingSession as unknown as SolidConsentSession
			);
		}
		const unsubscribeSessionBridge = onKernelSession(kernel, (live) => {
			attachSessionController(live as unknown as SolidConsentSession);
			const overriddenLanguage = kernel.getSnapshot().overrides.language;
			if (
				overriddenLanguage &&
				overriddenLanguage !== config.overrides?.language
			) {
				void live.setLanguage(overriddenLanguage);
			}
		});

		const sessionSurface = createMemo<SessionSurface | null>(() => {
			const currentSession = session();
			const state = controllerState();
			if (
				currentSession &&
				activeController &&
				state &&
				(state.envelope !== null || !firstPaintProjected)
			) {
				return {
					...state,
					controller: activeController,
					host,
					openSettings: host.openSettings,
					session: currentSession,
				};
			}
			if (firstPaintProjected && firstPaintInert) {
				return {
					...firstPaintProjected,
					controller: firstPaintInert.controller,
					host,
					openSettings: host.openSettings,
					session: firstPaintInert.session,
				};
			}
			return null;
		});

		const unsubscribe = kernel.subscribe((next) => {
			// Keep the first-paint snapshot while the session is still pending
			// its initial `/init` so hydration never flashes back to closed gates.
			if (
				options.firstPaint &&
				next.policy === null &&
				next.policyPending &&
				latestSnapshot === initialSnapshot
			) {
				return;
			}
			const previousUI = latestSnapshot.activeUI;
			latestSnapshot = next;
			setSnapshot(() => next);
			if (next.activeUI === 'dialog' && previousUI !== 'dialog') {
				activeController?.settingsOpened();
			} else if (previousUI === 'dialog' && next.activeUI !== 'dialog') {
				activeController?.closeSettings(NO_HOST);
			}
			iabGuard.check(next);
		});

		let active = true;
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
			clearRecords: () => runtime.clearRecords(),
			config: currentConfig,
			displayData,
			dispose() {
				active = false;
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
			iab,
			iabState,
			iabUnavailable,
			kernel,
			ownsKernel: Boolean(owned),
			promptPending,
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
					getLoadedScriptIds: () => {
						const own = registered.get(token);
						const loaded =
							(ownedLoader ?? extraLoader)?.getLoadedScriptIds() ?? [];
						return own
							? loaded.filter((id) => own.some((script) => script.id === id))
							: [];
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
			session,
			sessionSurface,
			setLanguage(language) {
				runtime.setLanguage(language);
			},
			setPromptPending(pending) {
				setPromptPending(pending);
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
			update(next) {
				const previous = current;
				current = next;
				setCurrentConfig(() => next);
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
