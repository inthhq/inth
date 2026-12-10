/**
 * Consent storage duration in whole days from a resolved policy's `consentMax`.
 *
 * Uses the same calendar rule as the gate engine (`earliestDeadline`) and the
 * native SDKs (`SessionIAB.consentMaxDays` on iOS, `consentMaxDeadlineLocked`
 * on Android): earliest deadline from `nowMs` over `policy.settings.consentMax`,
 * rounded up to whole days.
 */
import { earliestDeadline } from '@inth/policies/period';
import type { ResolvedPolicy } from '@inth/policies/types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Whole days rounded up from `policy.settings.consentMax`, or `undefined` when
 * the policy sets no maximum consent duration.
 */
export const consentMaxDaysFromPolicy = function consentMaxDaysFromPolicy(
	policy:
		| {
				readonly settings?: Pick<ResolvedPolicy['settings'], 'consentMax'>;
		  }
		| null
		| undefined,
	nowMs: number = Date.now()
): number | undefined {
	const periods = policy?.settings?.consentMax;
	if (!periods || periods.length === 0) {
		return undefined;
	}
	const at = new Date(nowMs).toISOString();
	const deadlineISO = earliestDeadline(at, periods);
	if (!deadlineISO) {
		return undefined;
	}
	const deadlineMs = Date.parse(deadlineISO);
	if (!Number.isFinite(deadlineMs)) {
		return undefined;
	}
	if (deadlineMs <= nowMs) {
		return 0;
	}
	return Math.ceil((deadlineMs - nowMs) / MS_PER_DAY);
};
