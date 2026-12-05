/**
 * Pure policies runtime pieces loaded in Step 1a of a deferred browser
 * engine import, so the policy engine evaluates in its own short task ahead
 * of `session.ts` and `session-kernel.ts`.
 *
 * @packageDocumentation
 * @internal
 */

export {
	digest,
	sameCanonical,
	sha256Hex,
	utf8Decode,
	utf8Encode,
} from '@inth/policies/digest';
export { envelope, firstLayer } from '@inth/policies/envelope';
export { allows, gate } from '@inth/policies/gate';
export { compareInstants, earliestDeadline } from '@inth/policies/period';
export {
	applyCommand,
	classifyAction,
	coveringRestrictions,
	initialState,
	observeSignals,
	restrictionsOf,
} from '@inth/policies/state';

/** Imports Step 2 (the consent session and transports). @internal */
export const loadSessionCore = () => import('./session-core');
