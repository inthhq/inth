'use client';

import type { ConsentKernel } from '@inth/sdk/engine';
import { getKernelSession, onKernelSession } from '@inth/sdk/iab-support';
import type {
	FirstPaintPayload,
	FirstPaintSurfaceData,
} from '@inth/sdk/session';
import { isOptOutConfirmationOpen } from '@inth/sdk/surface-actions';
import {
	generatePolicyAppearanceCSS,
	POLICY_APPEARANCE_STYLE_ID,
} from '@inth/sdk/ui/theme';
import {
	createSurfaceController,
	projectFirstPaint,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	FirstPaintInput,
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import {
	createContext,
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
	SessionSurfaceContext,
	useSessionSurface,
} from '~/context/session-surface-context';
import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { useActiveUI, useResolvedPresentation, useSetActiveUI } from '~/hooks';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useTheme } from '~/hooks/use-theme';
import { useKernel } from '~/use-kernel';
import { useUIConfig } from '~/use-ui-config';

import { sessionParts } from './links';
import { ConsentRequiredLinks } from './required-links';

/**
 * Set by an external host (such as Astro's dialog island via
 * `@inth/react/consent-dialog`) that already renders the page's required
 * persistent links, so `InthProvider`'s `SessionSurfaceBridge` does not mount
 * a duplicate `<nav data-testid="consent-persistent-links">`.
 *
 * @internal
 */
export const ExternalSessionHostContext = createContext(false);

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

const NOOP_ELEMENT_REF: ElementRef = () => undefined;
const NOOP_UNSUB = () => undefined;
const SUBSCRIBE_NOTHING = () => NOOP_UNSUB;
const GET_NULL_STATE = () => null;

/**
 * Builds a read-only `SessionSurface` from a server `FirstPaintSurfaceData`
 * projection so SSR and first client render before `/init` match byte-for-byte.
 */
const buildFirstPaintSurface = function buildFirstPaintSurface(
	data: FirstPaintSurfaceData,
	firstPaint: FirstPaintPayload,
	blockUntilChoice: boolean | undefined,
	setActiveUI: (ui: 'none' | 'banner' | 'dialog') => void,
	onEarlyAct?: (
		action: Parameters<SessionSurface['actions']['acted']>[0],
		host: SurfaceHost
	) => Promise<boolean>
): SessionSurface {
	const rawEnvelope = data.envelope as FirstPaintInput['envelope'];
	const input: FirstPaintInput = {
		envelope: rawEnvelope
			? { ...rawEnvelope, firstLayer: firstPaint.firstLayer }
			: null,
		presentation:
			blockUntilChoice === undefined ? undefined : { blockUntilChoice },
		view: data.view as FirstPaintInput['view'],
	};
	const state = projectFirstPaint(input);
	const open = new Set(firstPaint.open);
	const host: SurfaceHost = {
		closeSettings: () => setActiveUI('none'),
		openSettings: () => setActiveUI('dialog'),
	};
	const inertSession: ReactConsentSession = {
		acknowledge: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		cancel: () => undefined,
		capture: () => null,
		confirm: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		dismiss: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		envelope: input.envelope,
		has(target: unknown): boolean {
			if (typeof target === 'string') {
				return open.has(`purpose:${target}`) || open.has(target);
			}
			if (target && typeof target === 'object' && 'service' in target) {
				const { operation, service } = target as {
					service: string;
					operation?: string;
				};
				return operation
					? open.has(`${service}/${operation}`)
					: open.has(service);
			}
			return false;
		},
		markDelivered: () => undefined,
		pendingLifts: [],
		press: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		save: () => Promise.resolve({ ok: false, reason: 'first-paint' }),
		slotText: (slot) => state.text.slot(slot),
		subscribe: () => NOOP_UNSUB,
		view: input.view,
	};
	const inertController = createSurfaceController(inertSession, {
		adapter: {
			observeVisible: () => NOOP_UNSUB,
			schedule: () => NOOP_UNSUB,
			viewportWidth: () => undefined,
			watchViewport: () => NOOP_UNSUB,
		},
		presentation: input.presentation,
	});
	inertController.dispose();
	const wrapEarly = (
		actions: SessionSurface['actions']
	): SessionSurface['actions'] =>
		onEarlyAct
			? {
					...actions,
					act: (action, targetHost) => {
						void onEarlyAct(action, targetHost);
					},
					acted: (action, targetHost) => onEarlyAct(action, targetHost),
					as: (source) => wrapEarly(actions.as(source)),
				}
			: actions;
	const wrappedBanner = state.banner
		? { ...state.banner, actions: wrapEarly(state.banner.actions) }
		: null;
	return {
		...state,
		actions: wrapEarly(state.actions),
		banner: wrappedBanner,
		bindRef: () => NOOP_ELEMENT_REF,
		carrierRef: () => NOOP_ELEMENT_REF,
		controller: inertController,
		host,
		openSettings: host.openSettings,
		parts: sessionParts,
		replayTaps: () => NOOP_UNSUB,
		session: inertSession,
	};
};

/**
 * One controller per session (or `null` before a session exists). Each effect
 * disposes its own controller once no effect holds it: Strict Mode's unmount
 * and remount in one commit keeps it, and a new session disposes the old one.
 * A shared controller belongs to the page and is never disposed here.
 */
const useOptionalController = function useOptionalController(
	session: ReactConsentSession | null,
	shared: SurfaceController | undefined
): SurfaceController | null {
	const prompt = useResolvedPresentation()?.prompt;
	// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
	const [presentation] = useState(() =>
		prompt?.blockUntilChoice === undefined
			? undefined
			: { blockUntilChoice: prompt.blockUntilChoice }
	);
	const controller = useMemo(
		() =>
			session
				? (shared ?? createSurfaceController(session, { presentation }))
				: null,
		[session, shared, presentation]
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
	const controller = useOptionalController(session, shared);
	const state = useSyncExternalStore(
		controller ? controller.subscribe : SUBSCRIBE_NOTHING,
		controller ? controller.getState : GET_NULL_STATE,
		controller ? controller.getState : GET_NULL_STATE
	);
	const setActiveUI = useSetActiveUI();
	const activeUI = useActiveUI();
	const { nonce } = useUIConfig();
	const { colorScheme, noStyle } = useTheme();
	const prompt = useResolvedPresentation()?.prompt;

	// oxlint-disable-next-line react/hook-use-state -- Mutable queue shared between early-action callback and drain effect.
	const [pendingEarlyAct] = useState<
		{
			action: Parameters<SessionSurface['actions']['acted']>[0];
			host: SurfaceHost;
			resolve: (ok: boolean) => void;
		}[]
	>(() => []);
	const queueEarlyAct = useCallback(
		(
			action: Parameters<SessionSurface['actions']['acted']>[0],
			targetHost: SurfaceHost
		): Promise<boolean> =>
			new Promise<boolean>((resolve) => {
				pendingEarlyAct.push({ action, host: targetHost, resolve });
			}),
		[pendingEarlyAct]
	);

	const firstPaintSurface = useMemo(() => {
		if ((state !== null && state.envelope !== null) || !firstPaint?.surface) {
			return null;
		}
		return buildFirstPaintSurface(
			firstPaint.surface,
			firstPaint,
			prompt?.blockUntilChoice,
			setActiveUI,
			queueEarlyAct
		);
	}, [state, firstPaint, prompt?.blockUntilChoice, setActiveUI, queueEarlyAct]);

	useEffect(() => {
		if (!(state?.envelope && controller) || pendingEarlyAct.length === 0) {
			return;
		}
		const actions = state.banner?.actions ?? state.actions;
		for (const item of pendingEarlyAct.splice(0)) {
			void (async () => {
				item.resolve(await actions.acted(item.action, item.host));
			})();
		}
	}, [state, controller, pendingEarlyAct]);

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
	const kernel = useKernel();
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
		const host: SurfaceHost = {
			closeSettings: () => setActiveUI('none'),
			openSettings: () => setActiveUI('dialog'),
		};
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
	}, [controller, session, setActiveUI]);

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

	useEffect(() => {
		if (!setDeferredStyle) {
			return;
		}
		setDeferredStyle(
			surface === null ? null : { css: surfaceStyleCSS, id: styleId }
		);
	}, [setDeferredStyle, styleId, surface, surfaceStyleCSS]);

	return (
		<SessionSurfaceContext.Provider value={surface}>
			{surface === null || deferred ? null : (
				<style
					id={styleId}
					nonce={nonce}
					// oxlint-disable-next-line react/no-danger -- generatePolicyAppearanceCSS escapes `<`.
					dangerouslySetInnerHTML={{ __html: surfaceStyleCSS }}
				/>
			)}
			{children}
			{surface !== null && !shared && !externalHost ? (
				<ConsentRequiredLinks surface={surface} />
			) : null}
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
	useSessionSurface();
	if (!session) {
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
