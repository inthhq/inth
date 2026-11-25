'use client';

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { SessionSurfaceContext } from '~/context/session-surface-context';
import type {
	ElementRef,
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';
import { useActiveUI, useSetActiveUI } from '~/hooks';
import { useUIConfig } from '~/ui-config-context';

import { sessionParts } from './links';
import { ConsentRequiredLinks } from './required-links';

export interface ConsentSessionProviderProps {
	/** A started contract-2 session from `createConsentSession({ contract: 2, … })`. */
	session: ReactConsentSession;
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
 * it, and a new session disposes the old one.
 */
const useController = function useController(
	session: ReactConsentSession
): SurfaceController {
	const controller = useMemo(() => createSurfaceController(session), [session]);
	const held = useRef<SurfaceController | null>(null);
	useEffect(() => {
		held.current = controller;
		return () => {
			held.current = null;
			queueMicrotask(() => {
				if (held.current !== controller) {
					controller.dispose();
				}
			});
		};
	}, [controller]);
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
	children,
}: ConsentSessionProviderProps) => {
	const controller = useController(session);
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
			replayTaps: (view: Window | null) =>
				replayEarlyTaps(controller, host, view ?? undefined),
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
			<ConsentRequiredLinks surface={surface} />
		</SessionSurfaceContext.Provider>
	);
};
