/**
 * `has()` under contract 1: a category condition through `evaluateConsent`
 * and a service through `isVendorAllowed`, at a gate clock, exactly as
 * frameworks read them before contract 2.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { HasTarget, LegacyCondition } from '../session/has';
import { evaluateConsent, isVendorAllowed } from './has';

export const contractOneHas = function contractOneHas(
	snapshot: ConsentSnapshot,
	target: HasTarget | LegacyCondition,
	now = Date.now()
): boolean {
	if (typeof target === 'object' && 'service' in target) {
		return (
			!('operation' in target) && isVendorAllowed(snapshot, target.service, now)
		);
	}
	return evaluateConsent({ category: target }, snapshot, now);
};
