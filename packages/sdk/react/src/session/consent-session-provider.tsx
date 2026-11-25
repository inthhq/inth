'use client';

import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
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
 * One controller per session. Disposed after the provider unmounts for
 * good: Strict Mode's unmount and remount in one commit keeps it.
 */
const useController = function useController(
	session: ReactConsentSession
): SurfaceController {
	const controller = useMemo(() => createSurfaceController(session), [session]);
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			queueMicrotask(() => {
				if (!mounted.current) {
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
 * use the same snapshot; the viewport applies after hydration. Place it
 * inside `InthProvider`.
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
		if (wasOpen.current && activeUI !== 'dialog') {
			controller.closeSettings({
				closeSettings: () => undefined,
				openSettings: () => undefined,
			});
		}
		wasOpen.current = activeUI === 'dialog';
	}, [activeUI, controller]);

	const refs = useMemo(
		() => ({
			bindRef: (control: string) =>
				elementRef((element) => controller.bind(control, element)),
			carrierRef: (carrier: CarrierId) =>
				elementRef((element) => controller.observe(carrier, element)),
		}),
		[controller]
	);

	const surface = useMemo<SessionSurface>(() => {
		const host: SurfaceHost = {
			closeSettings: () => setActiveUI('none'),
			openSettings: () => setActiveUI('dialog'),
		};
		const layerOf = (source: string) =>
			source === 'banner' ? 'first' : 'settings';
		const { view } = state;
		return {
			...state,
			...refs,
			act: (action, source) =>
				controller.act(
					action,
					layerOf(source),
					host,
					source === 'banner' ? (state.banner?.view ?? view) : view
				),
			cancelLift: controller.cancelLift,
			close: () => controller.close(state.banner?.view ?? view),
			confirmLift: () => {
				void controller.confirmLift(view);
			},
			controller,
			lift: (control, right) => controller.lift(control, right, view),
			openSettings: host.openSettings,
			parts: sessionParts,
			press: (control, options) => {
				void controller.press(
					control,
					options,
					options?.source === 'banner' ? (state.banner?.view ?? view) : view
				);
			},
			pressRight: (control, source, right) =>
				controller.pressRight(control, layerOf(source), host, right, view),
			session,
			toggle: (control, value) => controller.toggle(control, value, view),
		};
	}, [state, refs, controller, session, setActiveUI]);

	return (
		<SessionSurfaceContext.Provider value={surface}>
			<style nonce={nonce}>{SESSION_CSS}</style>
			{children}
			<ConsentRequiredLinks surface={surface} />
		</SessionSurfaceContext.Provider>
	);
};
