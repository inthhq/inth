/**
 * Pure policy-packs runtime pieces loaded in Step 1a of a deferred browser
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
} from '@inth/policy-packs/digest';
export { envelope, firstLayer } from '@inth/policy-packs/envelope';
export { allows, gate } from '@inth/policy-packs/gate';
export { compareInstants, earliestDeadline } from '@inth/policy-packs/period';
export {
	applyCommand,
	classifyAction,
	coveringRestrictions,
	initialState,
	observeSignals,
	restrictionsOf,
} from '@inth/policy-packs/state';

/** Imports Step 2 (the consent session and transports). @internal */
export const loadSessionCore = () => import('./session-core');
