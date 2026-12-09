/**
 * Consent events: `onChoiceRecorded`, `onSurfaceShown`, and
 * `onPermissionsChanged`.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';

import type { ConsentEventMap } from '../protocol';
import { useConsentClient } from '../provider/consent-client-context';

/** Handlers for {@link useConsentEvents}. Each one is optional. */
export interface ConsentEventHandlers {
	/** An accept, reject, save or close recorded a choice. */
	readonly onChoiceRecorded?: (
		event: ConsentEventMap['choiceRecorded']
	) => void;
	/** The banner became visible. */
	readonly onSurfaceShown?: (event: ConsentEventMap['surfaceShown']) => void;
	/** `effectivePermissions` changed by value. */
	readonly onPermissionsChanged?: (
		event: ConsentEventMap['permissionsChanged']
	) => void;
}

/**
 * Subscribe to consent events emitted by the native core while the component
 * is mounted. Events are not replayed: read `snapshot.surfaceShownAt` for an
 * impression from before the mount.
 *
 * The latest handlers are called, so inline functions do not resubscribe.
 *
 * @param handlers - The events to subscribe to.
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
