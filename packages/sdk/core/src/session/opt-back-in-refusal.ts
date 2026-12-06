/**
 * Why lifting an opt-out right ("allow again") would be refused right now.
 *
 * One rule, read by everything that lifts or offers a lift: the session's
 * own press and confirm, the kernel's `optIn()`, and the consent UIs, which
 * show the control disabled with the reason beside it.
 *
 * While the browser sends Global Privacy Control, the opt-out the signal
 * stands for cannot be lifted. The policy's signal bindings say which
 * rights that is. The signal is read live: the session's state keeps a
 * signal it saw until a lift, so the state alone cannot say the browser
 * stopped sending it.
 */
import type { LockReason } from '@inth/policies/envelope';
import type { Id, ResolvedPolicy } from '@inth/policies/types';

/** The reasons a lift is refused for: a subset of the engine's lock reasons. */
export type OptBackInRefusal = Extract<LockReason, 'signal-active'>;

/** What the rule reads. */
export interface OptBackInRefusalInput {
	/** The policy in force. Its signal bindings name the rights a signal holds. */
	policy: Pick<ResolvedPolicy, 'signals'>;
	/** Whether the browser sends Global Privacy Control now. */
	gpc: boolean;
}

/**
 * The reason a lift of `right` is refused, in the engine's lock reason
 * names, or `undefined` when it would go ahead.
 *
 * @example
 * ```ts
 * optBackInRefusalOf({ gpc: true, policy }, 'california-opt-out:opt-out-sale-share');
 * // 'signal-active' in California, where GPC is bound to that right
 * ```
 */
export const optBackInRefusalOf = function optBackInRefusalOf(
	input: OptBackInRefusalInput,
	right: Id
): OptBackInRefusal | undefined {
	return input.gpc &&
		input.policy.signals.some(
			(binding) => binding.signal === 'gpc' && binding.right === right
		)
		? 'signal-active'
		: undefined;
};
