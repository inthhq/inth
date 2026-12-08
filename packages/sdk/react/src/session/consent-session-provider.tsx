'use client';

import type { ConsentKernel } from '@inth/sdk/engine';
import {
	commitDeferredFirstPaintTap,
	getKernelSession,
	onKernelSession,
	wakeKernelSession,
} from '@inth/sdk/iab-support';
import type { FirstPaintPayload } from '@inth/sdk/session';
import { isOptOutConfirmationOpen } from '@inth/sdk/surface-actions';
import {
	generatePolicyAppearanceCSS,
	POLICY_APPEARANCE_STYLE_ID,
} from '@inth/sdk/ui/theme';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { createHeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import {
	createContext,
	Suspense,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import {
	FirstPaintPrivacyChoicesLinkContext,
	FirstPaintRightPressContext,
	SessionSurfaceContext,
	useSessionSurface,
} from '~/context/session-surface-context';
import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { useActiveUI, useSetActiveUI } from '~/hooks';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useTheme } from '~/hooks/use-theme';
import { useKernel } from '~/use-kernel';
import { useUIConfig } from '~/use-ui-config';

import { buildFirstPaintSurface } from './first-paint-surface';
import { sessionParts } from './links';
import { ConsentRequiredLinks } from './required-links';

/**
 * Set by an external host (such as Astro's dialog island via
 * `@inth/react/headless`) that already renders the page's required
 * persistent links, so `InthProvider`'s `SessionSurfaceBridge` does not mount
 * a duplicate `<nav data-testid="consent-persistent-links">`.
 *
 * @internal
 */
export const ExternalSessionHostContext = createContext(false);

/**
 * Marks a dialog island mounted beside an external page host (such as Astro's
 * `session-surfaces.ts`) that already renders the page's required persistent
 * links, so `InthProvider` inside the island does not render a second
 * `<nav data-testid="consent-persistent-links">`.
 *
 * @internal
 */
export const ConsentDialogHost = ({ children }: { children?: ReactNode }) => (
	<ExternalSessionHostContext.Provider value={true}>
		{children}
	</ExternalSessionHostContext.Provider>
);

export interface ConsentSessionProviderProps {
	/**
	 * Explicit policies session. Optional when rendered inside `InthProvider`,
	 * which mounts the policies session surface automatically.
	 */
	session?: ReactConsentSession;
	/**
	 * The surface controller over `session`, when the page already has one:
	 * surfaces outside this tree (an Astro banner beside a dialog island)
	 * then share its banner lifecycle, draft and pending confirmation. The
	 * page owns it, so it also renders the required links and disposes it.
	 */
	controller?: SurfaceController;
	children?: ReactNode;
}

/** A ref callback that runs `attach` for the element it gets and undoes it when the element goes. */
const elementRef = (attach: (element: Element) => () => void): ElementRef => {
	let release: (() => void) | undefined;
	return (element) => {
		release?.();
		release = element ? attach(element) : undefined;
	};
};

const NOOP_UNSUB = () => undefined;
const SUBSCRIBE_NOTHING = () => NOOP_UNSUB;
const GET_NULL_STATE = () => null;

/**
 * One controller per session (or `null` before a session exists). Each effect
 * disposes its own controller once no effect holds it: Strict Mode's unmount
 * and remount in one commit keeps it, and a new session disposes the old one.
 * A shared controller belongs to the page and is never disposed here.
 *
 * While `recording`, the kernel is still recording on `session` a first-layer
 * tap the first paint took (`commitDeferredFirstPaintTap`): until it has,
 * the session owes that first layer, and a controller over it would open
 * the banner the tap answered. No controller takes the session until then.
 */
const useOptionalController = function useOptionalController(
	live: ReactConsentSession | null,
	shared: SurfaceController | undefined,
	recording: boolean
): SurfaceController | null {
	const session = recording ? null : live;
	const controller = useMemo(
		() => (session ? (shared ?? createSurfaceController(session)) : null),
		[session, shared]
	);
	const held = useRef<SurfaceController | null>(null);
	useEffect(() => {
		if (!controller || controller === shared) {
			return;
		}
		held.current = controller;
		return () => {
			held.current = null;
			queueMicrotask(() => {
				if (held.current !== controller) {
					controller.dispose();
				}
			});
		};
	}, [controller, shared]);
	return controller;
};

/**
 * Calls `done` once `kernel`'s session started, and recorded the tap a
 * first paint took, or failed to start.
 */
const afterSessionStarted = async function afterSessionStarted(
	kernel: ConsentKernel,
	done: () => void
): Promise<void> {
	try {
		await wakeKernelSession(kernel);
	} catch {
		// A session that cannot start records nothing: the banner asks again.
	}
	done();
};

const firstPaintLinkOf = (
	surface: SessionSurface | null,
	state: { readonly envelope: unknown } | null,
	firstPaint: FirstPaintPayload | undefined
) =>
	surface === null || !state?.envelope
		? (firstPaint?.privacyChoicesLink ?? null)
		: null;

/**
 * Stable surface provider that NEVER changes the React tree shape around
 * `children` when `session` transitions between `null` and a live session
 * (or between server `firstPaint` and the live session).
 */
const StableSessionSurfaceProvider = ({
	session,
	controller: shared,
	firstPaint,
	syncKernel = false,
	children,
}: {
	session: ReactConsentSession | null;
	controller?: SurfaceController;
	firstPaint?: FirstPaintPayload;
	/** Follow the session's banner into `kernel.activeUI` when overriding an outer kernel. */
	syncKernel?: boolean;
	children?: ReactNode;
}) => {
	// A first-layer accept or reject tapped on the first paint, which the
	// kernel records on its session as that session starts.
	const [earlyTap, setEarlyTap] = useState<'recording' | 'recorded' | null>(
		null
	);
	const controller = useOptionalController(
		session,
		shared,
		earlyTap === 'recording'
	);
	const state = useSyncExternalStore(
		controller ? controller.subscribe : SUBSCRIBE_NOTHING,
		controller ? controller.getState : GET_NULL_STATE,
		controller ? controller.getState : GET_NULL_STATE
	);
	const setActiveUI = useSetActiveUI();
	const activeUI = useActiveUI();
	const { nonce } = useUIConfig();
	const { colorScheme, noStyle } = useTheme();

	const kernel = useKernel();
	// oxlint-disable-next-line react/hook-use-state -- Mutable queue shared between early-action callback and drain effect.
	const [pendingEarlyAct] = useState<
		{
			action: Parameters<SessionSurface['actions']['acted']>[0];
			host: SurfaceHost;
			resolve: (ok: boolean) => void;
		}[]
	>(() => []);
	// oxlint-disable-next-line react/hook-use-state -- Held presses shared between early-press callback and drain effect.
	const [heldRights] = useState(() => createHeldRightPresses());
	const kernelHost = useMemo<SurfaceHost>(
		() => ({
			closeSettings: () => setActiveUI('none'),
			openSettings: () => setActiveUI('dialog'),
		}),
		[setActiveUI]
	);
	const [stagedDraft, setStagedDraft] = useState<ReadonlyMap<string, boolean>>(
		() => new Map()
	);
	const stagedDraftRef = useRef(stagedDraft);
	const queueEarlyToggle = useCallback(
		(control: string, value: boolean) => {
			setStagedDraft((previous) => {
				const next = new Map(previous);
				next.set(control, value);
				stagedDraftRef.current = next;
				return next;
			});
			void wakeKernelSession(kernel);
		},
		[kernel]
	);
	const queueEarlyAct = useCallback(
		(
			action: Parameters<SessionSurface['actions']['acted']>[0],
			targetHost: SurfaceHost,
			actionAt?: number
		): Promise<boolean> => {
			if (action === 'customize') {
				targetHost.openSettings();
				return Promise.resolve(true);
			}
			const liveState = controller?.getState();
			if (liveState?.envelope) {
				const liveActions = liveState.banner?.actions ?? liveState.actions;
				return liveActions.acted(action, targetHost);
			}
			if (
				(action === 'accept' || action === 'reject') &&
				commitDeferredFirstPaintTap(kernel, action, actionAt)
			) {
				setEarlyTap('recording');
				void afterSessionStarted(kernel, () => {
					setEarlyTap('recorded');
				});
				return Promise.resolve(true);
			}
			void wakeKernelSession(kernel);
			return new Promise<boolean>((resolve) => {
				pendingEarlyAct.push({ action, host: targetHost, resolve });
			});
		},
		[controller, kernel, pendingEarlyAct]
	);
	const queueEarlyPressRight = useCallback(
		(control: string, targetHost?: SurfaceHost, right?: string): void => {
			const liveState = controller?.getState();
			if (liveState?.envelope) {
				liveState.persistent.actions.pressRight(
					control,
					targetHost ?? kernelHost,
					right
				);
				return;
			}
			void wakeKernelSession(kernel);
			heldRights.hold(control, targetHost ?? kernelHost, right);
		},
		[controller, heldRights, kernel, kernelHost]
	);
	// A compact first paint has no surface to press on: the link's press
	// waits for the live session, as a first-paint surface's does.
	const pressFirstPaintRight = useCallback(
		(control: string) => queueEarlyPressRight(control),
		[queueEarlyPressRight]
	);

	const firstPaintSurface = useMemo(() => {
		if (
			earlyTap === 'recorded' ||
			(state !== null && state.envelope !== null) ||
			!firstPaint?.surface
		) {
			return null;
		}
		const built = buildFirstPaintSurface(
			firstPaint.surface,
			firstPaint,
			setActiveUI,
			queueEarlyAct,
			{ draft: stagedDraft, onToggle: queueEarlyToggle },
			queueEarlyPressRight
		);
		// The tap answered the first layer: its banner stays closed until the
		// live session, which recorded it, takes over. No surface at all
		// would let a streamed banner show the first paint's again.
		return earlyTap === 'recording' ? { ...built, banner: null } : built;
	}, [
		earlyTap,
		state,
		firstPaint,
		setActiveUI,
		queueEarlyAct,
		stagedDraft,
		queueEarlyToggle,
		queueEarlyPressRight,
	]);

	useEffect(() => {
		if (!(state?.envelope && controller)) {
			return;
		}
		if (stagedDraftRef.current.size > 0) {
			const staged = [...stagedDraftRef.current.entries()];
			stagedDraftRef.current = new Map();
			setStagedDraft(stagedDraftRef.current);
			for (const [control, value] of staged) {
				state.actions.toggle(control, value);
			}
		}
		heldRights.replay(state);
		if (pendingEarlyAct.length === 0) {
			return;
		}
		const liveState = controller.getState();
		const actions = liveState.banner?.actions ?? liveState.actions;
		for (const item of pendingEarlyAct.splice(0)) {
			void (async () => {
				item.resolve(await actions.acted(item.action, item.host));
			})();
		}
	}, [state, controller, heldRights, pendingEarlyAct]);

	// Leaving settings by any way but Save drops the draft (§3.4: nothing is recorded).
	const wasOpen = useRef(false);
	useEffect(() => {
		if (!controller) {
			return;
		}
		if (activeUI === 'dialog') {
			controller.settingsOpened();
		} else if (wasOpen.current) {
			controller.closeSettings({
				closeSettings: () => undefined,
				openSettings: () => undefined,
			});
		}
		wasOpen.current = activeUI === 'dialog';
	}, [activeUI, controller]);

	// Keep kernel.activeUI in step when the session banner closes (e.g. after a
	// partial save in the expanded banner), and also open it when an explicit
	// `<ConsentSessionProvider session={...}>` overrides an outer kernel.
	const surfaceState = firstPaintSurface ?? state;
	const hasState = surfaceState !== null;
	const bannerOpen = hasState && surfaceState.banner !== null;
	const wasBannerOpen = useRef(bannerOpen);
	useBrowserLayoutEffect(() => {
		if (!hasState) {
			wasBannerOpen.current = false;
			return;
		}
		const closedBanner = wasBannerOpen.current && !bannerOpen;
		wasBannerOpen.current = bannerOpen;
		if (!syncKernel) {
			if (closedBanner && kernel.getSnapshot().activeUI === 'banner') {
				kernel.set.activeUI('none');
			}
			return;
		}
		const follow = () => {
			const shown = kernel.getSnapshot().activeUI ?? 'none';
			if (bannerOpen && shown === 'none' && !isOptOutConfirmationOpen(kernel)) {
				kernel.set.activeUI('banner');
			} else if (!bannerOpen && shown === 'banner') {
				kernel.set.activeUI('none');
			}
		};
		follow();
		return kernel.subscribe(follow);
	}, [bannerOpen, hasState, kernel, syncKernel]);

	const fixed = useMemo(() => {
		if (!(controller && session)) {
			return null;
		}
		const host = kernelHost;
		return {
			bindRef: (control: string) =>
				elementRef((element) => controller.bind(control, element)),
			carrierRef: (carrier: CarrierId, code?: boolean) =>
				elementRef((element) =>
					controller.observe(carrier, element, { code: code === true })
				),
			controller,
			host,
			openSettings: host.openSettings,
			parts: sessionParts,
			replayTaps: (view: Window | null, own?: SurfaceHost) =>
				replayEarlyTaps(controller, own ?? host, view ?? undefined),
			session,
		};
	}, [controller, session, kernelHost]);

	const liveSurface = useMemo<SessionSurface | null>(
		() => (state && fixed ? { ...state, ...fixed } : null),
		[state, fixed]
	);
	const surface = firstPaintSurface ?? liveSurface;
	const deferred = useContext(DeferredSessionContext);
	const externalHost = useContext(ExternalSessionHostContext);
	const setDeferredStyle = deferred?.setStyle;
	const policyAppearanceCSS = useMemo(
		() =>
			noStyle
				? ''
				: generatePolicyAppearanceCSS(surface?.appearance, colorScheme),
		[colorScheme, noStyle, surface?.appearance]
	);
	const surfaceStyleCSS = policyAppearanceCSS
		? `${SESSION_CSS}\n${policyAppearanceCSS}`
		: SESSION_CSS;
	const styleId = policyAppearanceCSS ? POLICY_APPEARANCE_STYLE_ID : undefined;

	// Keyed on whether a surface shows, not on the surface: a switch press
	// changes the surface, not its CSS, and must not re-render the shell.
	const hasSurface = surface !== null;
	useEffect(() => {
		if (!setDeferredStyle) {
			return;
		}
		setDeferredStyle(hasSurface ? { css: surfaceStyleCSS, id: styleId } : null);
	}, [setDeferredStyle, styleId, hasSurface, surfaceStyleCSS]);

	const firstPaintLink = firstPaintLinkOf(surface, state, firstPaint);

	return (
		<SessionSurfaceContext.Provider value={surface}>
			<FirstPaintPrivacyChoicesLinkContext.Provider value={firstPaintLink}>
				<FirstPaintRightPressContext.Provider
					value={firstPaintLink?.right ? pressFirstPaintRight : null}
				>
					{surface === null || deferred ? null : (
						<style
							id={styleId}
							nonce={nonce}
							// oxlint-disable-next-line react/no-danger -- generatePolicyAppearanceCSS escapes `<`.
							dangerouslySetInnerHTML={{ __html: surfaceStyleCSS }}
						/>
					)}
					{children}
					{shared || externalHost || deferred ? null : (
						<Suspense fallback={null}>
							{surface === null ? null : (
								<ConsentRequiredLinks surface={surface} />
							)}
						</Suspense>
					)}
				</FirstPaintRightPressContext.Provider>
			</FirstPaintPrivacyChoicesLinkContext.Provider>
		</SessionSurfaceContext.Provider>
	);
};

/**
 * Automatic session surface bridge mounted inside `InthProvider`. Connects to
 * the kernel's live `ConsentSession` as soon as `init()` creates it, and
 * projects server `firstPaint` surface data before `/init` settles so SSR and
 * hydration match without a flash or tree remount.
 *
 * @internal
 */
export const SessionSurfaceBridge = ({
	kernel,
	firstPaint,
	children,
}: {
	kernel: ConsentKernel;
	firstPaint?: FirstPaintPayload;
	children?: ReactNode;
}) => {
	const subscribeSession = useCallback(
		(listener: () => void) => onKernelSession(kernel, () => listener()),
		[kernel]
	);
	const readSession = useCallback(
		() => getKernelSession(kernel) as ReactConsentSession | null,
		[kernel]
	);
	const currentSession = useSyncExternalStore(
		subscribeSession,
		readSession,
		readSession
	);

	return (
		<StableSessionSurfaceProvider
			firstPaint={firstPaint}
			session={currentSession}
		>
			{children}
		</StableSessionSurfaceProvider>
	);
};

/**
 * Provides a policies session's surface controller to stock components.
 *
 * `InthProvider` now mounts this automatically for its own policies session,
 * so most apps do not need to render `ConsentSessionProvider`. Kept exported
 * for apps or islands that supply an explicit `session` or shared `controller`,
 * and as a pass-through alias when rendered without `session` inside
 * `InthProvider`.
 */
export const ConsentSessionProvider = ({
	session,
	controller: shared,
	children,
}: ConsentSessionProviderProps) => {
	const kernel = useKernel();
	const outer = useSessionSurface();
	if (!session || (outer && outer.session === session && !shared)) {
		return children;
	}
	return (
		<StableSessionSurfaceProvider
			controller={shared}
			session={session as ControllerSession & ReactConsentSession}
			syncKernel={session !== getKernelSession(kernel)}
		>
			{children}
		</StableSessionSurfaceProvider>
	);
};
