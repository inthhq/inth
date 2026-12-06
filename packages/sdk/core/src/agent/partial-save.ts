/**
 * The rules of a save the person did not make in full, which the kernel
 * applies once the consent tools load (see `kernel/partial-save-rules.ts`).
 *
 * @packageDocumentation
 */

import { partialSaveRules } from '../kernel/partial-save-rules';
import type { PartialSaveRules } from '../kernel/partial-save-rules';

const rules: PartialSaveRules = {
	keepsGrant(save, key) {
		if (save.grants === 'none') {
			return true;
		}
		const held = save.previous?.categories[key];
		const { fingerprint, maxAgeMs } = save.policy.choice;
		// Held means in force: an expired grant is switched on anew.
		return (
			held?.value === true &&
			held.basis.kind === 'choice-v1' &&
			held.basis.fingerprint === fingerprint &&
			(maxAgeMs === null || held.confirmedAt + maxAgeMs > save.actionAt)
		);
	},
	vendorGrants(grants, previous) {
		// Only the vendors this action moved: newly denied, or a denial
		// lifted. Never a fresh confirmation of vendors it did not touch,
		// denied or not; the backend keeps its earlier decision for those.
		const wasDenied = new Set(previous?.denied);
		const decided = Object.entries(grants).filter(
			([id, granted]) => granted === wasDenied.has(id)
		);
		return decided.length > 0 ? Object.fromEntries(decided) : undefined;
	},
};

/** Let the kernel record saves the person did not make in full. */
export const installPartialSaveRules =
	function installPartialSaveRules(): void {
		partialSaveRules.current ??= rules;
	};
