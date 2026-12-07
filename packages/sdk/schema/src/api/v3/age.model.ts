/**
 * The visitor's age as the site knows it, on the schema-3 wire. The SDK
 * sends a whole-year range, never a birth date, and never sends `unknown`
 * for an age the site knows.
 */

/** Whole years, half-open: `atLeast <= age < below`. */
export interface V3AgeRange {
	atLeast?: number;
	below?: number;
}

/** What the site set: a range, or `unknown`. */
export type V3AgeInput = 'unknown' | V3AgeRange;

/** Largest whole-year bound the wire accepts. */
export const V3_AGE_MAX = 150;

const isWholeYear = (value: number): boolean =>
	Number.isInteger(value) && value >= 0 && value <= V3_AGE_MAX;

/**
 * Whether `range` is a valid wire range: whole years 0–150, at least one
 * bound, `atLeast < below` and `below >= 1`.
 */
export const isV3AgeRange = function isV3AgeRange(range: V3AgeRange): boolean {
	const { atLeast, below } = range;
	if (atLeast === undefined && below === undefined) {
		return false;
	}
	if (atLeast !== undefined && !isWholeYear(atLeast)) {
		return false;
	}
	if (below !== undefined && (!isWholeYear(below) || below < 1)) {
		return false;
	}
	return atLeast === undefined || below === undefined || atLeast < below;
};

/** A single known age `n` as the range `n-(n+1)`. */
export const ageRangeOf = function ageRangeOf(age: number): V3AgeRange {
	return { atLeast: age, below: age + 1 };
};

/**
 * A legacy inclusive band (`'13-15'`) as a half-open range
 * (`{ atLeast: 13, below: 16 }`). It is never read as a narrower age.
 * Returns `null` for anything that is not a band.
 */
export const ageRangeFromLegacyBand = function ageRangeFromLegacyBand(
	band: string
): V3AgeRange | null {
	const match = /^(?<low>\d{1,3})?-(?<high>\d{1,3})?$/u.exec(band);
	if (match?.groups === undefined) {
		return null;
	}
	const { low, high } = match.groups;
	const range: V3AgeRange = {};
	if (low !== undefined) {
		range.atLeast = Number(low);
	}
	if (high !== undefined) {
		range.below = Number(high) + 1;
	}
	return isV3AgeRange(range) ? range : null;
};

/**
 * Encodes an age input or widened age cell as a wire parameter string:
 * `'unknown'`, `'<atLeast>-<below>'`, `'<atLeast>-'` or `'-<below>'`.
 */
export const encodeAgeParam = function encodeAgeParam(
	input: V3AgeInput
): string {
	if (input === 'unknown') {
		return 'unknown';
	}
	if (!isV3AgeRange(input)) {
		throw new RangeError('Age range must be whole years with a bound');
	}
	return `${input.atLeast ?? ''}-${input.below ?? ''}`;
};

/** Parses an `age` parameter value; `null` when it is not in the grammar. */
export const parseAgeParam = function parseAgeParam(
	value: string
): V3AgeInput | null {
	if (value === 'unknown') {
		return 'unknown';
	}
	const match = /^(?<low>\d{1,3})?-(?<high>\d{1,3})?$/u.exec(value);
	if (match?.groups === undefined) {
		return null;
	}
	const { low, high } = match.groups;
	const range: V3AgeRange = {};
	if (low !== undefined) {
		range.atLeast = Number(low);
	}
	if (high !== undefined) {
		range.below = Number(high);
	}
	return isV3AgeRange(range) ? range : null;
};
