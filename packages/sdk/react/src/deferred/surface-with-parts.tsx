'use client';

/**
 * The stock banner and dialog for a deferred root.
 *
 * The server renders each one in full, so the banner is in the first HTML
 * and paints with it. In the browser a surface's code loads with the
 * engine; until then React keeps the server's markup, and the banner's
 * inline script records taps and hides it. Under a provider that is not
 * deferred, a surface loads its code at once.
 *
 * @packageDocumentation
 * @internal
 */

import { importChunk } from '@inth/sdk/runtime/import-chunk';
import type { ComponentType, ReactNode } from 'react';
import {
	Fragment,
	Suspense,
	createContext,
	createElement,
	startTransition,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useState,
	useSyncExternalStore,
} from 'react';

import type * as BannerModuleNamespace from '../components/prompt/index';
import type { ConsentBannerProps } from '../components/prompt/index';
import { StreamedFirstPaintContext } from '../context';
import { SessionSurfaceContext } from '../context/session-surface-context';
import { GlobalThemeContext } from '../context/theme-context';
import { V3UIConfigContext } from '../use-ui-config';
import type { BannerHold } from './banner-hold';
import { DeferredSessionContext } from './deferred-session-context';
import { read } from './read';
import { recordOnce } from './recorded-promise.model';

// oxlint-disable-next-line typescript/no-explicit-any -- Props pass through unchanged.
type AnyComponent = ComponentType<any>;

/** A surface's props, passed through unchanged. */
type SurfaceProps = Record<string, unknown>;

/** What a deferred root's engine module offers the surfaces. */
interface EngineSurfaces {
	ConsentBanner: AnyComponent;
	OptOutConfirmation: AnyComponent;
	/** Loads the container the server rendered the banner in. */
	preloadServerContainer?: () => Promise<void>;
	/** Loads what a streamed banner hydrates with before the engine's surface. */
	preloadStreamedFirstPaint?: () => Promise<void>;
}

const subscribeNothing = () => () => undefined;
const clientSnapshot = () => false;
const serverSnapshot = () => true;

/** Called by the banner once it hydrated, for a root without a hold. */
const BannerHydratedContext = createContext<(() => void) | null>(null);

/**
 * The root's values a banner hydrates against: those it had when the page
 * hydrated, so they match the server's markup. The banner's code can
 * arrive after the root's values changed, such as a policy the browser
 * resolved on a prerendered page; hydrating against those renders what
 * the server did not, and React fails the hydration. A held banner keeps
 * them until it wakes (`banner-hold.ts`); any other takes the current
 * ones once it hydrated.
 */
const HeldValues = ({ children }: { children: ReactNode }): ReactNode => {
	const session = useContext(DeferredSessionContext);
	const surface = useContext(SessionSurfaceContext);
	const theme = useContext(GlobalThemeContext);
	const ui = useContext(V3UIConfigContext);
	const hold = session?.bannerHold;
	const hydrating = useSyncExternalStore(
		subscribeNothing,
		clientSnapshot,
		serverSnapshot
	);
	// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
	const [frozen] = useState(() => {
		if (!hydrating) {
			return null;
		}
		hold?.claim();
		return { session, surface, theme, ui };
	});
	const [live, setLive] = useState(() => frozen === null);
	const hydrated = useCallback(() => {
		if (!hold) {
			setLive(true);
		}
	}, [hold]);
	useEffect(() => {
		if (!(hold && frozen)) {
			return undefined;
		}
		const follow = () => {
			if (hold.state() !== 'live') {
				return;
			}
			if (hold.inPlace()) {
				// In a transition: React hydrates a boundary still the server's
				// markup before it takes the new values, instead of rendering
				// it again from scratch.
				startTransition(() => {
					setLive(true);
				});
			} else {
				// The markup is stale: the banner renders anew from these.
				setLive(true);
			}
		};
		follow();
		return hold.subscribe(follow);
	}, [frozen, hold]);
	useLayoutEffect(() => {
		if (live) {
			hold?.keepFocus();
		}
	}, [hold, live]);
	useEffect(() => {
		if (live) {
			hold?.liveCommitted();
		}
	}, [hold, live]);
	const values = frozen && !live ? frozen : { session, surface, theme, ui };
	// Markup the engine no longer shows is not hydrated: another element in
	// its place drops it, and the banner renders anew, as without a hold.
	const stale = Boolean(hold && frozen && live && !hold.inPlace());
	return (
		<DeferredSessionContext.Provider value={values.session}>
			<SessionSurfaceContext.Provider value={values.surface}>
				<GlobalThemeContext.Provider value={values.theme}>
					<V3UIConfigContext.Provider value={values.ui}>
						<BannerHydratedContext.Provider value={hydrated}>
							{stale ? <Fragment key="anew">{children}</Fragment> : children}
						</BannerHydratedContext.Provider>
					</V3UIConfigContext.Provider>
				</GlobalThemeContext.Provider>
			</SessionSurfaceContext.Provider>
		</DeferredSessionContext.Provider>
	);
};

/**
 * Tells a held banner's root once the banner under it hydrated: a parent's
 * effects run after its children's. One child, so `useId` in the banner
 * reads the same path as on the server.
 */
const Hydrated = ({
	children,
	hold,
}: {
	children: ReactNode;
	hold: BannerHold | undefined;
}): ReactNode => {
	const onHydrated = useContext(BannerHydratedContext);
	// A render that replaced the markup moved focus to the page.
	useLayoutEffect(() => {
		hold?.keepFocus();
	});
	useEffect(() => {
		hold?.hydrated();
		onHydrated?.();
	}, [hold, onHydrated]);
	return children;
};

const deferredSurface = function deferredSurface<Module>(
	key: string,
	load: () => Promise<Module>,
	pick: (component: Record<string, AnyComponent>) => AnyComponent,
	root: (module: Module) => AnyComponent,
	engineKey: keyof EngineSurfaces
): AnyComponent {
	// Started at module evaluation on the server, so a render finds it
	// loaded rather than suspending the surface into a later chunk.
	const loadDirect = recordOnce(load);
	if (typeof window === 'undefined') {
		loadDirect();
	}
	const fromEngine = async (engine: unknown): Promise<AnyComponent> => {
		const surfaces = engine as Partial<EngineSurfaces>;
		if (surfaces[engineKey]) {
			// The banner hydrates over the server's markup: its container must be
			// in before it renders, or the container suspends inside a boundary
			// that is still hydrating, and an update there makes React replace
			// the server's banner with a client render.
			if (engineKey === 'ConsentBanner') {
				await Promise.all([
					surfaces.preloadServerContainer?.(),
					surfaces.preloadStreamedFirstPaint?.(),
				]);
			}
			return pick(
				surfaces[engineKey] as unknown as Record<string, AnyComponent>
			);
		}
		return pick(
			root(await loadDirect()) as unknown as Record<string, AnyComponent>
		);
	};
	const Gate = (props: SurfaceProps): ReactNode => {
		const session = useContext(DeferredSessionContext);
		// Under a deferred root the surface comes from the engine's module,
		// once the engine attached; elsewhere from its own.
		const component =
			typeof window === 'undefined' || !session
				? pick(
						root(read(loadDirect())) as unknown as Record<string, AnyComponent>
					)
				: read(session.surface(key, fromEngine));
		const surface = useContext(SessionSurfaceContext);
		const streamed = useContext(StreamedFirstPaintContext);
		if (key !== 'ConsentBanner') {
			return createElement(component, props);
		}
		const hold = session?.bannerHold;
		// Woken, the banner hydrates over markup the server rendered from the
		// first paint. A streamed banner builds that surface itself.
		const hydrateWith =
			hold?.state() === 'woken' && surface === null && streamed === undefined
				? (session?.getFirstPaintSurface?.() ?? null)
				: surface;
		// The same tree on the server and in the browser, so `useId` agrees.
		return (
			<SessionSurfaceContext.Provider value={hydrateWith}>
				<Hydrated hold={hold}>{createElement(component, props)}</Hydrated>
			</SessionSurfaceContext.Provider>
		);
	};
	const Surface = (props: SurfaceProps) => {
		const boundary = (
			<Suspense fallback={null}>
				<Gate {...props} />
			</Suspense>
		);
		return key === 'ConsentBanner' ? (
			<HeldValues>{boundary}</HeldValues>
		) : (
			boundary
		);
	};
	return Surface;
};

/** A deferred surface with lazily created deferred parts under `names`. */
export const surfaceWithParts = function surfaceWithParts<Module>(
	key: keyof EngineSurfaces,
	load: () => Promise<Module>,
	root: (module: Module) => AnyComponent,
	names: readonly string[]
): AnyComponent {
	const component = deferredSurface(
		key,
		load,
		(surface) => surface as unknown as AnyComponent,
		root,
		key
	);
	const cache: Record<string, AnyComponent> = {};
	for (const name of names) {
		Object.defineProperty(component, name, {
			configurable: true,
			enumerable: true,
			get() {
				cache[name] ??= deferredSurface(
					`${key}.${name}`,
					load,
					(surface) => surface[name] as AnyComponent,
					root,
					key
				);
				return cache[name];
			},
		});
	}
	return component;
};

type BannerModule = typeof BannerModuleNamespace;

/**
 * `ConsentBanner` whose code loads with a deferred root's engine.
 *
 * @internal
 */
export const DeferredConsentBanner = surfaceWithParts(
	'ConsentBanner',
	async (): Promise<BannerModule> => {
		const module = await importChunk(
			() => import('../components/prompt/index'),
			(chunk) =>
				typeof chunk.ConsentBanner === 'function' &&
				typeof chunk.preloadServerContainer === 'function'
					? chunk
					: undefined
		);
		// The container the server rendered loads with the banner, so
		// hydration keeps the server's markup without a second wait.
		await module.preloadServerContainer();
		return module;
	},
	(module) => module.ConsentBanner,
	[]
) as ComponentType<ConsentBannerProps>;
