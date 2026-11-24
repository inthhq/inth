/**
 * `has()` under contract 1: a category condition through `evaluateConsent`
 * and a service through `isVendorAllowed`, at a gate clock, exactly as
 * frameworks read them before contract 2.
 *
 * @packageDocumentation
 * @internal
 */

import type { ContractOneHas } from '../session/has';
import { evaluateConsent, isVendorAllowed } from './has';

export const contractOneHas: ContractOneHas = function contractOneHas(
	snapshot,
	target,
	now = Date.now()
) {
	if (typeof target === 'object' && 'service' in target) {
		return (
			!('operation' in target) && isVendorAllowed(snapshot, target.service, now)
		);
	}
	return evaluateConsent({ category: target }, snapshot, now);
};
