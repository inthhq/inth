'use client';

/**
 * `InthProvider` for client-rendered apps (`#consent-provider` browser
 * condition). Loads `./client-engine` dynamically through a lean client
 * deferred shell so the page mounts without pulling SSR commit, plain-script,
 * banner-hold, or first-paint-projection modules into the first-load bundle.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import { pendingBootSnapshot } from '@inth/sdk/runtime/deferred-boot';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import {
	EARLY_TAP_HOLD_PRESSES_KEY,
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import { isFirstPaintRemoteScriptOpen } from '@inth/sdk/surface-actions/plain-scripts';
import { scheduleDeferredEngine as scheduleDeferredEngineBase } from '@inth/sdk/ui/utils/schedule-deferred-engine';
import { applyThemeSlots } from '@inth/sdk/ui/utils/theme-slots';
import type { ComponentType, ReactNode } from 'react';
import {
	createElement,
	Suspense,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';

import type { PrivacyChoicesLinkProjection } from '../components/privacy-choices-link/session-privacy-choices-link.model';
import { STATIC_BANNER_ATTR } from '../components/prompt/static-banner-shell';
import {
	KernelContext,
	ProviderServicesContext,
	StreamedFirstPaintContext,
	StreamedPrefetchContext,
} from '../context';
import { SessionSurfaceContext } from '../context/session-surface-context';
import type { SessionSurface } from '../context/session-surface-context';
import { useColorScheme } from '../hooks/use-color-scheme';
import { useIsHydrated } from '../hooks/use-is-hydrated';
import type {
	InthProviderOptions,
	InthProviderProps,
	OwnedRuntimeProviderProps,
} from '../provider';
import { V3ThemeProvider } from '../theme-provider';
import type { V3UIConfigValue } from '../use-ui-config';
import { createBannerHold } from './banner-hold';
import type { BannerHold } from './banner-hold';
import type * as ClientEngine from './client-engine';
import { createDeferredKernel } from './create-deferred-kernel';
import type { DeferredKernelHandle } from './create-deferred-kernel';
import { DeferredSessionContext } from './deferred-session-context';
import type {
	DeferredSession,
	DeferredSessionStyle,
} from './deferred-session-context';
import { liveRootKey } from './live-root-key';
import { read } from './read';
import { record, recordOnce } from './recorded-promise.model';
import type { Recorded } from './recorded-promise.model';
import { watchForInput } from './visitor-input';

type EngineModule = typeof ClientEngine;

interface ClientShellSession extends DeferredSession {
	links: Recorded<ComponentType | undefined>;
	publishSurface: (
		surface: SessionSurface | null,
		links: ComponentType | undefined,
		firstPaintSurface?: SessionSurface | null
	) => void;
	dispose: () => void;
	resume: () => void;
}

const subscribeHydrated = (onStoreChange: () => void) => {
	onStoreChange();
	return () => undefined;
};
const hydratedOnClient = () => true;
const notHydratedOnServer = () => false;
const EMPTY_HTML = { __html: '' };

const AfterHydration = ({ children }: { children: ReactNode }): ReactNode =>
	useSyncExternalStore(subscribeHydrated, hydratedOnClient, notHydratedOnServer)
		? children
		: null;

const RequiredLinksSlot = ({
	links,
}: {
	links: Recorded<ComponentType | undefined>;
}): ReactNode => {
	const Links = read(links);
	return Links ? createElement(Links) : null;
};

const holdPresses = (hold: boolean): void => {
	const queue = earlyTapQueue();
	if (queue) {
		queue[EARLY_TAP_HOLD_PRESSES_KEY] = hold ? 1 : 0;
	}
};

const clientRootNeedsEngine = (options: InthProviderOptions): boolean =>
	Boolean(
		options.experiment ||
		options.enabled === false ||
		(options as { userConsent?: unknown }).userConsent !== undefined ||
		(options.networkBlocker && options.networkBlocker.enabled !== false)
	);

const isFirstPaintPayload = (
	value: FirstPaint | FirstPaintPayload | undefined
): value is FirstPaintPayload =>
	Boolean(value && !('gates' in value && 'init' in value));

const canDeferWithFirstPaint = (
	options: InthProviderOptions,
	firstPaint: FirstPaintPayload
): boolean =>
	!clientRootNeedsEngine(options) &&
	!(
		options.remoteScripts === true && isFirstPaintRemoteScriptOpen(firstPaint)
	) &&
	!options.consentSource &&
	!options.scripts?.length;

const createClientSession = (
	snapshot: ConsentSnapshot,
	options: InthProviderOptions,
	loadEngine: () => Promise<EngineModule>,
	holdBannerPresses: boolean
): ClientShellSession => {
	let start: () => void = () => undefined;
	let releasingTools: ReturnType<typeof setTimeout> | undefined;
	let disposed = false;
	const started = new Promise<void>((resolve) => {
		start = resolve;
	});
	let requestEngine: () => void = () => start();
	const handle = createDeferredKernel({
		consentCategories: options.consentCategories,
		localSurfaces: false,
		presentation: options.presentation,
		requestEngine: () => requestEngine(),
		serverSnapshot: snapshot,
		snapshot,
		webMCP: options.webMCP,
	});
	const surfaces = new Map<string, Recorded<unknown>>();
	let publishedSurface: SessionSurface | null = null;
	let requiredLinks: ComponentType | undefined;
	let publishedFirstPaintSurface: SessionSurface | null = null;
	const bannerHold: BannerHold | undefined = holdBannerPresses
		? createBannerHold({
				activeUI: () => handle.kernel.getSnapshot().activeUI,
				claimTaps: () => {
					const queue = earlyTapQueue();
					queue?.taps?.splice(0);
					queue?.stop?.();
					if (queue) {
						queue[EARLY_TAP_HOLD_PRESSES_KEY] = 0;
					}
					(window as unknown as Record<string, unknown>)[
						EARLY_TAPS_WINDOW_KEY
					] = {};
				},
				hiddenStyleIds: [EARLY_TAP_STYLE_ID],
				ready: handle.ready,
				subscribe: (listener) => handle.kernel.subscribe(listener),
				surface: () => publishedSurface,
			})
		: undefined;
	let disposingHold: ReturnType<typeof setTimeout> | undefined;
	// oxlint-disable-next-line promise/prefer-await-to-then -- Resolves once the engine attaches.
	const links = record(handle.ready.then(() => requiredLinks));

	if (holdBannerPresses && typeof document !== 'undefined') {
		holdPresses(true);
	}

	let engineAttempt: Promise<EngineModule> | undefined;
	let engineLoad: Recorded<EngineModule> | undefined;
	const engine = (): Recorded<EngineModule> => {
		if (
			!engineLoad ||
			(engineLoad.status === 'rejected' && loadEngine() !== engineAttempt)
		) {
			engineLoad = record(
				(async () => {
					await started;
					engineAttempt = loadEngine();
					return await engineAttempt;
				})()
			);
			const load = engineLoad;
			void (async () => {
				try {
					await load;
				} catch (error) {
					if (!disposed && typeof document !== 'undefined') {
						holdPresses(false);
						document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
					}
					handle.fail(error);
				}
			})();
		}
		return engineLoad;
	};
	engine();
	requestEngine = () => {
		start();
		const load = engine();
		if (load.status === 'rejected') {
			handle.fail(load.reason);
		}
	};

	return {
		bannerHold,
		dispose: () => {
			disposed = true;
			if (holdBannerPresses) {
				holdPresses(false);
			}
			if (bannerHold) {
				disposingHold = setTimeout(bannerHold.dispose, 0);
			}
			releasingTools = setTimeout(handle.releaseTools, 0);
		},
		engine,
		getFirstPaintSurface: () => publishedFirstPaintSurface,
		getSurface: () => publishedSurface,
		handle,
		links,
		publishSurface: (nextSurface, nextLinks, nextFirstPaintSurface) => {
			publishedSurface = nextSurface;
			requiredLinks = nextLinks;
			publishedFirstPaintSurface = nextFirstPaintSurface ?? null;
			bannerHold?.check();
		},
		resume: () => {
			disposed = false;
			clearTimeout(disposingHold);
			clearTimeout(releasingTools);
		},
		start,
		surface<Value>(
			key: string,
			pick: (loaded: unknown) => Value | PromiseLike<Value>
		) {
			let value = surfaces.get(key) as Recorded<Value> | undefined;
			if (!value) {
				value = record(
					// oxlint-disable-next-line promise/prefer-await-to-then -- Resolves once the engine attaches.
					handle.ready.then(async () => {
						const picked = await pick(await engine());
						if (key === 'ConsentBanner' && bannerHold) {
							await bannerHold.released();
						}
						return picked;
					})
				);
				surfaces.set(key, value);
			}
			return value;
		},
	};
};

/**
 * Mounts `DeferredEngineHost` via state/effect on client-only SPAs so React 19
 * never applies its 300ms Suspense commit throttle, while propagating terminal
 * chunk-load errors to an enclosing error boundary after all retries exhaust.
 */
const ClientEngineSlot = ({
	attach,
	engine,
	options,
}: {
	attach: DeferredKernelHandle['attach'];
	engine: () => Recorded<EngineModule>;
	options: InthProviderOptions;
}): ReactNode => {
	const [loaded, setLoaded] = useState<EngineModule | null>(() => {
		const initial = engine();
		return initial.status === 'fulfilled'
			? (initial.value as EngineModule)
			: null;
	});
	const [terminalError, setTerminalError] = useState<unknown>(null);
	useEffect(() => {
		let active = true;
		const attachLoad = () => {
			const load = engine();
			if (load.status === 'fulfilled') {
				setLoaded(load.value as EngineModule);
				return;
			}
			const wait = async (): Promise<void> => {
				try {
					const module = await load;
					if (active) {
						setLoaded(module as EngineModule);
					}
				} catch (error) {
					if (!active) {
						return;
					}
					const next = engine();
					if (next === load) {
						setTerminalError(error);
					} else {
						attachLoad();
					}
				}
			};
			void wait();
		};
		attachLoad();
		return () => {
			active = false;
		};
	}, [engine]);
	if (terminalError !== null) {
		throw terminalError;
	}
	if (!loaded) {
		return null;
	}
	return (
		<loaded.DeferredEngineHost
			attach={attach}
			committed={undefined}
			options={options}
		/>
	);
};

const SuspenseEngineSlot = ({
	options,
	session,
}: {
	options: InthProviderOptions;
	session: ClientShellSession;
}): ReactNode => {
	const loaded = read(session.engine()) as EngineModule;
	return (
		<loaded.DeferredEngineHost
			attach={session.handle.attach}
			committed={undefined}
			options={options}
		/>
	);
};

interface ClientDeferredShellProps {
	children?: ReactNode;
	defer: boolean;
	live: string;
	loadEngine: () => Promise<EngineModule>;
	options: InthProviderOptions;
	privacyChoicesLink?: PrivacyChoicesLinkProjection;
	slotAfterMount: boolean;
	snapshot: ConsentSnapshot;
	useClientSlot: boolean;
}

const ClientDeferredShell = ({
	children,
	defer,
	live,
	loadEngine,
	options,
	privacyChoicesLink,
	slotAfterMount,
	snapshot,
	useClientSlot,
}: ClientDeferredShellProps): ReactNode => {
	// oxlint-disable-next-line react/hook-use-state -- Created once, at mount.
	const [session] = useState(() => {
		const created = createClientSession(
			snapshot,
			options,
			loadEngine,
			slotAfterMount
		);
		if (!defer) {
			created.start();
		}
		return created;
	});

	useEffect(() => {
		if (!defer) {
			return undefined;
		}
		watchForInput();
		return scheduleDeferredEngineBase(session.start, {
			listenServerStartFailed: false,
		});
	}, [defer, session]);

	useEffect(() => {
		session.resume();
		return session.dispose;
	}, [session]);

	// oxlint-disable-next-line react/hook-use-state -- The live options at mount.
	const [liveAtMount] = useState(live);
	useEffect(() => {
		if (live !== liveAtMount) {
			session.start();
		}
	}, [live, liveAtMount, session]);

	useColorScheme(options.colorScheme);

	const [attached, setAttached] = useState<{
		links?: ComponentType;
		surface: SessionSurface | null;
		theme?: InthProviderOptions['theme'];
	}>({ surface: null });
	const [engineAttached, setEngineAttached] = useState(false);
	useEffect(() => {
		let active = true;
		// oxlint-disable-next-line promise/prefer-await-to-then -- Clears boot fallback once the engine attaches.
		void session.handle.ready.then(() => {
			if (active) {
				setEngineAttached(true);
			}
		});
		return () => {
			active = false;
		};
	}, [session]);

	const [attachedStyle, setAttachedStyle] = useState<
		DeferredSessionStyle | null | undefined
	>(undefined);
	const effectiveTheme = attached.theme ?? options.theme;

	const themeConfig = useMemo(
		() => ({
			colorScheme: options.colorScheme,
			disableAnimation: options.disableAnimation,
			noStyle: options.noStyle,
			scrollLock: options.scrollLock,
			theme: effectiveTheme,
			trapFocus: options.trapFocus,
		}),
		[
			effectiveTheme,
			options.colorScheme,
			options.disableAnimation,
			options.noStyle,
			options.scrollLock,
			options.trapFocus,
		]
	);
	const uiConfig = useMemo<V3UIConfigValue>(
		() => ({
			components: applyThemeSlots(
				effectiveTheme?.slots,
				options.components,
				'className'
			),
			legalLinks: options.legalLinks,
			nonce: options.nonce,
			preloadDialog: options.preloadDialog,
			presentation: options.presentation,
			styles: options.styles,
			theme: effectiveTheme,
		}),
		[
			effectiveTheme,
			options.components,
			options.legalLinks,
			options.nonce,
			options.preloadDialog,
			options.presentation,
			options.styles,
		]
	);

	const requiredLinksSlot = useMemo(
		() => (
			<Suspense fallback={null}>
				<RequiredLinksSlot links={session.links} />
			</Suspense>
		),
		[session.links]
	);
	const deferredSession = useMemo(
		() => ({
			...session,
			attached: engineAttached,
			privacyChoicesLink: engineAttached ? undefined : privacyChoicesLink,
			setStyle: setAttachedStyle,
			setSurface: (
				surface: SessionSurface | null,
				theme?: InthProviderOptions['theme'],
				links?: ComponentType,
				firstPaintSurface?: SessionSurface | null
			) => {
				session.publishSurface(surface, links, firstPaintSurface);
				setAttached({ links, surface, theme });
			},
		}),
		[engineAttached, privacyChoicesLink, session]
	);

	const slot = useClientSlot ? (
		<ClientEngineSlot
			attach={session.handle.attach}
			engine={() => session.engine() as Recorded<EngineModule>}
			options={options}
		/>
	) : (
		<Suspense fallback={null}>
			<SuspenseEngineSlot
				options={options}
				session={session}
			/>
		</Suspense>
	);

	const hasFirstPaintSurface = Boolean(
		options.firstPaint &&
		'surface' in options.firstPaint &&
		options.firstPaint.surface
	);
	let sessionStyleNode: ReactNode = null;
	if (attachedStyle === undefined) {
		if (hasFirstPaintSurface) {
			sessionStyleNode = (
				<style
					// oxlint-disable-next-line react/no-danger -- Empty: keeps the server's `<style>` across hydration.
					dangerouslySetInnerHTML={EMPTY_HTML}
					nonce={options.nonce}
					suppressHydrationWarning
				/>
			);
		}
	} else if (attachedStyle !== null) {
		sessionStyleNode = (
			<style
				id={attachedStyle.id}
				nonce={options.nonce}
				// oxlint-disable-next-line react/no-danger -- generatePolicyAppearanceCSS escapes `<`.
				dangerouslySetInnerHTML={{ __html: attachedStyle.css }}
			/>
		);
	}

	return (
		<DeferredSessionContext.Provider value={deferredSession}>
			<KernelContext.Provider value={session.handle.kernel}>
				<ProviderServicesContext.Provider value={session.handle.services}>
					<V3ThemeProvider
						themeConfig={themeConfig}
						uiConfig={uiConfig}
					>
						<SessionSurfaceContext.Provider value={attached.surface}>
							<StreamedPrefetchContext.Provider value={undefined}>
								<StreamedFirstPaintContext.Provider value={undefined}>
									{sessionStyleNode}
									{children}
								</StreamedFirstPaintContext.Provider>
							</StreamedPrefetchContext.Provider>
							{slotAfterMount ? <AfterHydration>{slot}</AfterHydration> : slot}
							{hasFirstPaintSurface ? (
								requiredLinksSlot
							) : (
								<Suspense fallback={null}>
									{attached.links ? createElement(attached.links) : null}
								</Suspense>
							)}
						</SessionSurfaceContext.Provider>
					</V3ThemeProvider>
				</ProviderServicesContext.Provider>
			</KernelContext.Provider>
		</DeferredSessionContext.Provider>
	);
};

/**
 * Builds `InthProvider` around the engine import it loads.
 *
 * @internal
 */
export const createConsentProvider = function createConsentProvider(
	importEngine: () => Promise<EngineModule> = () => import('./client-engine')
): (props: InthProviderProps) => ReactNode {
	const loadEngine = recordOnce(() =>
		importChunk(importEngine, (module) =>
			typeof module.InthProvider === 'function' &&
			typeof module.DeferredEngineHost === 'function'
				? module
				: undefined
		)
	);

	const EngineProvider = (props: InthProviderProps): ReactNode => {
		const loaded = read(loadEngine());
		return <loaded.InthProvider {...props} />;
	};

	const Provider = (props: InthProviderProps): ReactNode => {
		const clientRender = useIsHydrated();
		// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
		const [deferPlan] = useState(() => {
			if (props.runtime || !props.options) {
				return null;
			}
			const { options } = props as OwnedRuntimeProviderProps;
			if (options.firstPaint) {
				if (
					!isFirstPaintPayload(options.firstPaint) ||
					!canDeferWithFirstPaint(options, options.firstPaint)
				) {
					return null;
				}
				const fp = options.firstPaint;
				return {
					defer: !clientRender && fp.firstLayer !== 'none',
					firstPaint: fp,
					hydrating: !clientRender,
					pending: pendingBootSnapshot({
						branding: fp.branding,
						consentCategories: options.consentCategories,
						gpc: fp.gpc,
						overrides: options.overrides,
					}),
				};
			}
			// Client-rendered SPAs without server `firstPaint` still render their
			// page immediately through `ClientDeferredShell` so `<Suspense>`
			// never hides the page or triggers React 19's 300ms Suspense commit
			// throttle. When `consentManifest()` placed a static banner in
			// `index.html` (already removed by its inline script for returning
			// visitors), defer engine download until priority images finish or
			// the visitor interacts so LCP images get full mobile bandwidth.
			if (clientRootNeedsEngine(options) || options.consentSource) {
				return null;
			}
			const hasStaticBanner =
				typeof document !== 'undefined' &&
				document.querySelector(`[${STATIC_BANNER_ATTR}]`) !== null;
			return {
				defer: hasStaticBanner,
				firstPaint: undefined,
				hydrating: false,
				pending: pendingBootSnapshot({
					consentCategories: options.consentCategories,
					overrides: options.overrides,
				}),
			};
		});

		if (!deferPlan) {
			return (
				<Suspense fallback={null}>
					<EngineProvider {...props} />
				</Suspense>
			);
		}
		const { children } = props;
		const { options } = props as OwnedRuntimeProviderProps;
		const engineOptions = deferPlan.firstPaint
			? { ...options, firstPaint: deferPlan.firstPaint }
			: options;
		return (
			<ClientDeferredShell
				defer={deferPlan.defer}
				live={liveRootKey({ options })}
				loadEngine={loadEngine}
				options={engineOptions}
				privacyChoicesLink={deferPlan.firstPaint?.privacyChoicesLink}
				slotAfterMount={deferPlan.hydrating}
				snapshot={deferPlan.pending}
				useClientSlot={!deferPlan.firstPaint}
			>
				{children}
			</ClientDeferredShell>
		);
	};
	return Provider;
};

/**
 * Provides the policies consent session to the tree under it.
 */
export const InthProvider = createConsentProvider();
