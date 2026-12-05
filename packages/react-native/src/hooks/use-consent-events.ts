/**
 * The consent events web's `InthProvider` takes as `onChoiceRecorded`,
 * `onSurfaceShown` and `onPermissionsChanged`.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';

import type { ConsentEventMap } from '../protocol';
import { useConsentClient } from '../provider/consent-client-context';

/** Handlers for {@link useConsentEvents}. Each one is optional. */
export interface ConsentEventHandlers {
	/** An accept, reject, save or close recorded a choice. Web's `onChoiceRecorded`. */
	readonly onChoiceRecorded?: (
		event: ConsentEventMap['choiceRecorded']
	) => void;
	/** The banner became visible. Web's `onSurfaceShown`. */
	readonly onSurfaceShown?: (event: ConsentEventMap['surfaceShown']) => void;
	/** `effectivePermissions` changed by value. Web's `onPermissionsChanged`. */
	readonly onPermissionsChanged?: (
		event: ConsentEventMap['permissionsChanged']
	) => void;
}

/**
 * Hear the consent events the native core sends while the component is
 * mounted, with web's payloads. Events are not replayed: read
 * `snapshot.surfaceShownAt` for an impression from before the mount.
 *
 * The latest handlers are called, so inline functions do not resubscribe.
 *
 * @param handlers - The events to hear.
 *
 * @example
 * ```tsx
 * useConsentEvents({
 * 	onChoiceRecorded: ({ consentAction, timeToDecisionMs }) =>
 * 		analytics.track('consent_choice', { consentAction, timeToDecisionMs }),
 * });
 * ```
 */
export const useConsentEvents = function useConsentEvents(
	handlers: ConsentEventHandlers
): void {
	const client = useConsentClient();
	const latest = useRef(handlers);
	useLayoutEffect(() => {
		latest.current = handlers;
	});

	useEffect(() => {
		const stops = [
			client.onChoiceRecorded((event) =>
				latest.current.onChoiceRecorded?.(event)
			),
			client.onSurfaceShown((event) => latest.current.onSurfaceShown?.(event)),
			client.onPermissionsChanged((event) =>
				latest.current.onPermissionsChanged?.(event)
			),
		];
		return () => {
			for (const stop of stops) {
				stop();
			}
		};
	}, [client]);
};
