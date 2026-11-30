/**
 * Pure opt-out category union helper shared by stored-record readers and
 * contract 1's opt-out rules.
 *
 * @internal
 */

import {
	LEGACY_OPT_OUT_CATEGORIES,
	OPTIONAL_CONSENT_CATEGORIES,
} from './types';
import type { OptionalConsentCategory } from './types';

/**
 * Joins the categories two copies of a held opt-out withhold, in canonical
 * category order. A missing list is a record stored before opt-outs kept
 * their own, and stands for {@link LEGACY_OPT_OUT_CATEGORIES}: a copy is
 * never read as withholding less than that. Returns `undefined` (legacy)
 * when the join adds nothing to the legacy list, so a legacy record stays
 * legacy.
 */
export const unionOptOutCategories = function unionOptOutCategories(
	left: readonly OptionalConsentCategory[] | undefined,
	right: readonly OptionalConsentCategory[] | undefined
): OptionalConsentCategory[] | undefined {
	if (left === undefined && right === undefined) {
		return undefined;
	}
	const joined = new Set<OptionalConsentCategory>([
		...(left ?? LEGACY_OPT_OUT_CATEGORIES),
		...(right ?? LEGACY_OPT_OUT_CATEGORIES),
	]);
	if (
		(left === undefined || right === undefined) &&
		[...joined].every((category) =>
			(LEGACY_OPT_OUT_CATEGORIES as readonly string[]).includes(category)
		)
	) {
		return undefined;
	}
	return OPTIONAL_CONSENT_CATEGORIES.filter((category) => joined.has(category));
};
