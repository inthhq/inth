'use client';

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceHost } from '@inth/sdk/ui/utils/envelope-controller';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { SessionSurfaceContext } from '~/context/session-surface-context';
import type {
	ReactConsentSession,
	SessionSurface,
} from '~/context/session-surface-context';
import { useSetActiveUI } from '~/hooks';

export interface ConsentSessionProviderProps {
	/** A started contract-2 session from `createConsentSession({ contract: 2, … })`. */
	session: ReactConsentSession;
	children?: ReactNode;
}

/**
 * Renders the stock components inside it from a contract-2 session's
 * envelope (impl/sdk.md §4.2). The behaviour is the shared
 * `createSurfaceController`; this provider only exposes its state to React
 * and turns its bindings into ref callbacks. Place it inside `InthProvider`.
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
	const controller = useMemo(
		() =>
			createSurfaceController(session, {
				viewportWidth:
					typeof window === 'undefined' ? undefined : window.innerWidth,
			}),
		[session]
	);
	const state = useSyncExternalStore(
		controller.subscribe,
		controller.getState,
		controller.getState
	);
	const setActiveUI = useSetActiveUI();
	const refs = useRef(new Map<string, (element: Element | null) => void>());

	useEffect(() => {
		const resize = () => controller.setViewportWidth(window.innerWidth);
		window.addEventListener('resize', resize);
		return () => window.removeEventListener('resize', resize);
	}, [controller]);

	const surface = useMemo<SessionSurface>(() => {
		const host: SurfaceHost = {
			closeSettings: () => setActiveUI('none'),
			openSettings: () => setActiveUI('dialog'),
		};
		const layerOf = (source: string) =>
			source === 'banner' ? 'first' : 'settings';
		/** One stable ref callback per key, so React keeps elements bound across renders. */
		const refFor = (key: string, attach: (element: Element) => () => void) => {
			let ref = refs.current.get(key);
			if (!ref) {
				let release: (() => void) | undefined;
				ref = (element) => {
					release?.();
					release = element ? attach(element) : undefined;
				};
				refs.current.set(key, ref);
			}
			return ref;
		};
		return {
			...state,
			act: (action, source) => controller.act(action, layerOf(source), host),
			bind: (control) =>
				refFor(`bind:${control}`, (element) =>
					controller.bind(control, element)
				),
			cancelConfirm: controller.cancelConfirm,
			close: controller.close,
			deliver: (key, targets) =>
				refFor(`deliver:${key}:${targets.join(',')}`, (element) =>
					controller.observe(element, targets)
				),
			lift: controller.lift,
			press: (control, options) => {
				void controller.press(control, options);
			},
			pressRight: (control, source, right) =>
				controller.pressRight(control, layerOf(source), host, right),
			session,
			toggle: controller.toggle,
		};
	}, [state, controller, session, setActiveUI]);

	return (
		<SessionSurfaceContext.Provider value={surface}>
			{children}
		</SessionSurfaceContext.Provider>
	);
};
