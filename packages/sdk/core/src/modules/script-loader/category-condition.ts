import type { AllConsentNames } from '../../consent/consent-types';

// Inlined so this module stays side-effect free with zero runtime imports.
const CATEGORY_NAMES: ReadonlySet<string> = new Set([
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
]);

const MAX_DEPTH = 16;

export const isCategoryName = (value: string): boolean =>
	CATEGORY_NAMES.has(value);

/**
 * Returns the category names in `value`, or `null` when `value` is not a
 * valid condition over known categories.
 *
 * @internal
 */
export const categoryConditionNames = function categoryConditionNames(
	value: unknown,
	depth = 0
): AllConsentNames[] | null {
	if (typeof value === 'string') {
		return CATEGORY_NAMES.has(value) ? [value as AllConsentNames] : null;
	}
	if (
		typeof value !== 'object' ||
		value === null ||
		Array.isArray(value) ||
		depth > MAX_DEPTH
	) {
		return null;
	}
	const record = value as Record<string, unknown>;
	const keys = Object.keys(record);
	if (keys.length !== 1) {
		return null;
	}
	if (Object.hasOwn(record, 'not')) {
		return categoryConditionNames(record.not, depth + 1);
	}
	const operands = Object.hasOwn(record, 'and') ? record.and : record.or;
	if (
		!(Object.hasOwn(record, 'and') || Object.hasOwn(record, 'or')) ||
		!Array.isArray(operands) ||
		operands.length === 0
	) {
		return null;
	}
	const names: AllConsentNames[] = [];
	for (const operand of operands) {
		const nested = categoryConditionNames(operand, depth + 1);
		if (!nested) {
			return null;
		}
		names.push(...nested);
	}
	return names;
};

/** @internal */
export const isCategoryCondition = (value: unknown): boolean =>
	categoryConditionNames(value) !== null;
