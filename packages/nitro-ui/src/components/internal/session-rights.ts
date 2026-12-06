/**
 * What the stock surfaces need to render a right link (impl/sdk.md §4.2):
 * whether a signal holds the right, and the two-step lift waiting for its
 * confirmation.
 *
 * The session owns the pending lift: reopening settings within its window
 * shows the confirmation again for the same request, Confirm takes step 2
 * of exactly that request, Dismiss cancels it, and it closes when the
 * session's 15-minute window does (§10.7).
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';

import type {
	ConsentSession,
	PendingOptBackInRequest,
} from '../../session/types';

interface SignalEntry {
	readonly right?: string;
	readonly scope?: string;
	readonly optedBackInAt?: string;
}

/**
 * Whether an active signal (GPC) exercises `right`. Such a right follows
 * the signal and is not lifted from a stock surface.
 *
 * @param session - The session.
 * @param right - The right.
 * @returns `true` while the signal holds it.
 */
export const signalHolds = (session: ConsentSession, right: string): boolean =>
	(session.state.signals as readonly SignalEntry[]).some(
		(signal) =>
			signal.right === right &&
			signal.optedBackInAt === undefined &&
			signal.scope === 'device'
	);

/**
 * The session's two-step lifts waiting for their confirmation, kept current
 * as they start, complete, are cancelled or run out of time.
 *
 * @param session - The session.
 * @returns The pending lifts.
 */
export const usePendingLifts = function usePendingLifts(
	session: ConsentSession
): readonly PendingOptBackInRequest[] {
	const subscribe = useCallback(
		(listener: () => void) => session.subscribe(listener),
		[session]
	);
	const read = useCallback(
		() => JSON.stringify(session.pendingOptBackIns),
		[session]
	);
	const key = useSyncExternalStore(subscribe, read, read);
	return useMemo(() => JSON.parse(key) as PendingOptBackInRequest[], [key]);
};

/**
 * The lift of `right` from `control` waiting for its confirmation.
 *
 * @param pending - From {@link usePendingLifts}.
 * @param control - The right-link control.
 * @param right - The right.
 * @returns The request, or `undefined` without one.
 */
export const pendingLiftOf = (
	pending: readonly PendingOptBackInRequest[],
	control: string,
	right: string
): PendingOptBackInRequest | undefined =>
	pending.find((each) => each.control === control && each.right === right);
