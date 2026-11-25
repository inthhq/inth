/**
 * Which first layer a recorded Close or Continue put away.
 *
 * A dismissal where the envelope's `onClose` (or `onContinue`) records
 * nothing leaves the first layer owed: the session shows it again on the
 * next launch (impl/sdk.md §3.4). The prompt on screen still ends, whoever
 * pressed it: the stock banner's ×, or a host's own Close or Continue
 * through `session.dismiss`. The session marks the layer here once core
 * recorded the dismissal, and the banner reads it, so a host-drawn Close
 * puts the stock banner away too.
 */

import type { ConsentSession } from './types';

const dismissed = new WeakMap<ConsentSession, string>();
const listeners = new WeakMap<ConsentSession, Set<() => void>>();

/**
 * The key of the first layer a session shows now: its policy and the kind
 * of first layer. `null` without an envelope.
 *
 * @param session - The session.
 * @returns The key.
 */
export const layerKey = (session: ConsentSession): string | null =>
	session.envelope === null
		? null
		: `${session.policy?.hash ?? ''}|${session.envelope.firstLayer}`;

/**
 * Mark the layer `key` names as put away by a recorded dismissal.
 *
 * @param session - The session.
 * @param key - From {@link layerKey}, read when the dismissal was pressed.
 */
export const markLayerDismissed = function markLayerDismissed(
	session: ConsentSession,
	key: string
): void {
	if (dismissed.get(session) === key) {
		return;
	}
	dismissed.set(session, key);
	for (const listener of listeners.get(session) ?? []) {
		listener();
	}
};

/**
 * The key of the last first layer a recorded dismissal put away.
 *
 * @param session - The session.
 * @returns The key, or `undefined`.
 */
export const dismissedLayer = (session: ConsentSession): string | undefined =>
	dismissed.get(session);

/**
 * Listen for a layer being put away.
 *
 * @param session - The session.
 * @param listener - Called after each {@link markLayerDismissed} that changed it.
 * @returns Stops listening.
 */
export const subscribeDismissedLayer = function subscribeDismissedLayer(
	session: ConsentSession,
	listener: () => void
): () => void {
	let set = listeners.get(session);
	if (set === undefined) {
		set = new Set();
		listeners.set(session, set);
	}
	set.add(listener);
	return () => {
		set.delete(listener);
	};
};
