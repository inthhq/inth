/**
 * Which first layer a Close or a decision put away on this screen.
 *
 * A recorded Close (under an `onClose` that records nothing) leaves the
 * envelope owing the same first layer, so the surface keeps a latch to stay
 * closed. The latch names the layer and the session state it was put away
 * in: the policy, the layer kind, the clear generation (`capture().resets`)
 * and the subject. A clear, another subject or another policy is a layer
 * owed afresh, which the person has not acted on, so it shows again, as core
 * itself forgets its `dismissed` on a clear.
 */

import type { Envelope } from '../protocol/consent-snapshot.model';
import type { ConsentSession } from './types';

/**
 * The latch key for `envelope`'s first layer as `session` owes it now.
 *
 * @param session - The session.
 * @param envelope - The envelope whose first layer is on screen.
 * @returns A key two latches of the same owed layer share.
 */
export const firstLayerLatch = function firstLayerLatch(
	session: ConsentSession,
	envelope: Envelope
): string {
	const capture = session.capture();
	return JSON.stringify([
		session.policy?.hash ?? null,
		envelope.firstLayer,
		capture?.resets ?? 0,
		capture?.subjectId ?? session.subjectId,
	]);
};

/**
 * Whether a latch still applies: the session still owes a first layer.
 * Once it owes none, whatever owes one later is new.
 *
 * @param session - The session.
 * @returns `false` once the session owes no first layer.
 */
export const latchHolds = (session: ConsentSession): boolean =>
	session.envelope === null || session.envelope.firstLayer !== 'none';
