'use client';

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import {
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { SessionSurfaceContext } from '~/context/session-surface-context';
import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';
import { useActiveUI, useResolvedPresentation, useSetActiveUI } from '~/hooks';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useKernel } from '~/use-kernel';
import { useUIConfig } from '~/use-ui-config';

import { sessionParts } from './links';
import { ConsentRequiredLinks } from './required-links';

export interface ConsentSessionProviderProps {
	/** A started contract-2 session from `createConsentSession({ contract: 2, … })`. */
	session: ReactConsentSession;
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

/**
 * One controller per session. Each effect disposes its own controller once
 * no effect holds it: Strict Mode's unmount and remount in one commit keeps
 * it, and a new session disposes the old one. A shared controller belongs
 * to the page and is never disposed here.
 */
const useController = function useController(
	session: ReactConsentSession,
	shared: SurfaceController | undefined
): SurfaceController {
	// The envelope lays the banner out from the project config; the
	// provider's `presentation.prompt` only asks to block, from the first
	// render, server included. `ConsentBanner` sets its own on top (§4.3).
	const prompt = useResolvedPresentation()?.prompt;
	// oxlint-disable-next-line react/hook-use-state -- Read once, at mount.
	const [presentation] = useState(() =>
		prompt?.blockUntilChoice === undefined
			? undefined
			: { blockUntilChoice: prompt.blockUntilChoice }
	);
	const controller = useMemo(
		() => shared ?? createSurfaceController(session, { presentation }),
		[session, shared, presentation]
	);
	const held = useRef<SurfaceController | null>(null);
	useEffect(() => {
		if (controller === shared) {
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
 * Renders the stock components inside it from a contract-2 session's
 * envelope (impl/sdk.md §4.2), and the links the envelope requires on
 * every page whatever else the page mounts. The behaviour is the shared
 * `createSurfaceController`; this provider exposes its state to React and
 * turns its bindings into ref callbacks. Server and first client render
 * use the same snapshot. Place it inside `InthProvider`.
 *
 * @example
 * ```tsx
 * <InthProvider options={options}>
 *   <ConsentSessionProvider session={session}>
 *     <ConsentBanner />
 *     <ConsentDialog />
 *   </ConsentSessionProvider>
 * </InthProvider>
 * ```
 */
export const ConsentSessionProvider = ({
	session,
	controller: shared,
	children,
}: ConsentSessionProviderProps) => {
	const controller = useController(session, shared);
	const state = useSyncExternalStore(
		controller.subscribe,
		controller.getState,
		controller.getState
	);
	const setActiveUI = useSetActiveUI();
	const activeUI = useActiveUI();
	const { nonce } = useUIConfig();

	// Leaving settings by any way but Save drops the draft (§3.4: nothing is recorded).
	const wasOpen = useRef(false);
	useEffect(() => {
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

	// The kernel's surface follows the envelope's banner: open while a first
	// layer waits for an answer, none once it is answered. The prompt's
	// in-place options and Escape run on the kernel's surface session, which
	// only expands a banner the kernel shows; a contract-1 rule (an opt-out
	// region's, say) must not decide that. It follows before paint, so a
	// press as soon as the banner shows already expands, and again whenever
	// the kernel settles its own surface (its rule resolving after mount).
	const kernel = useKernel();
	const bannerOpen = state.banner !== null;
	useBrowserLayoutEffect(() => {
		const follow = () => {
			const shown = kernel.getSnapshot().activeUI ?? 'none';
			if (bannerOpen && shown === 'none') {
				setActiveUI('banner');
			} else if (!bannerOpen && shown === 'banner') {
				setActiveUI('none');
			}
		};
		follow();
		return kernel.subscribe(follow);
	}, [bannerOpen, kernel, setActiveUI]);

	const fixed = useMemo(() => {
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

	const surface = useMemo<SessionSurface>(
		() => ({ ...state, ...fixed }),
		[state, fixed]
	);

	return (
		<SessionSurfaceContext.Provider value={surface}>
			<style nonce={nonce}>{SESSION_CSS}</style>
			{children}
			{shared ? null : <ConsentRequiredLinks surface={surface} />}
		</SessionSurfaceContext.Provider>
	);
};
