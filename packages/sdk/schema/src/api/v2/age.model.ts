/**
 * The visitor's age as the site knows it, on the `/v1/consent/init` wire
 * (api.md §3.1, final-shape D24, §10.2). The SDK sends a whole-year range,
 * never a birth date, and never sends `unknown` for an age the site knows.
 */

/** Whole years, half-open: `atLeast <= age < below`. */
export interface V2AgeRange {
	atLeast?: number;
	below?: number;
}

/** What the site set: a range, or `unknown`. */
export type V2AgeInput = 'unknown' | V2AgeRange;

/** Largest whole-year bound the wire accepts. */
export const V2_AGE_MAX = 150;

const isWholeYear = (value: number): boolean =>
	Number.isInteger(value) && value >= 0 && value <= V2_AGE_MAX;

/**
 * Whether `range` is a valid wire range: whole years 0–150, at least one
 * bound, `atLeast < below` and `below >= 1`.
 */
export const isV2AgeRange = function isV2AgeRange(range: V2AgeRange): boolean {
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
export const ageRangeOf = function ageRangeOf(age: number): V2AgeRange {
	return { atLeast: age, below: age + 1 };
};

/**
 * A contract-1 band (`'13-15'`, inclusive) as a contract-2 range
 * (`{ atLeast: 13, below: 16 }`). It is never read as a narrower age.
 * Returns `null` for anything that is not a band.
 */
export const ageRangeFromLegacyBand = function ageRangeFromLegacyBand(
	band: string
): V2AgeRange | null {
	const match = /^(?<low>\d{1,3})?-(?<high>\d{1,3})?$/u.exec(band);
	if (match?.groups === undefined) {
		return null;
	}
	const { low, high } = match.groups;
	const range: V2AgeRange = {};
	if (low !== undefined) {
		range.atLeast = Number(low);
	}
	if (high !== undefined) {
		range.below = Number(high) + 1;
	}
	return isV2AgeRange(range) ? range : null;
};

/**
 * The `age` query value for `/init` and `/context`. The SDK widens a known
 * age to release cells with the engine's `ageCell` before encoding it;
 * before it has bounds it sends the site's whole-year range and the server
 * widens it (§3.1, final-shape §10.2). `unknown` only when the site set no
 * age.
 */
export const encodeAgeParam = function encodeAgeParam(
	input: V2AgeInput
): string {
	if (input === 'unknown') {
		return 'unknown';
	}
	if (!isV2AgeRange(input)) {
		throw new RangeError('Age range must be whole years with a bound');
	}
	return `${input.atLeast ?? ''}-${input.below ?? ''}`;
};

/** Parses an `age` query value; `null` when it is not in the grammar. */
export const parseAgeParam = function parseAgeParam(
	value: string
): V2AgeInput | null {
	if (value === 'unknown') {
		return 'unknown';
	}
	const match = /^(?<low>\d{1,3})?-(?<high>\d{1,3})?$/u.exec(value);
	if (match?.groups === undefined) {
		return null;
	}
	const { low, high } = match.groups;
	const range: V2AgeRange = {};
	if (low !== undefined) {
		range.atLeast = Number(low);
	}
	if (high !== undefined) {
		range.below = Number(high);
	}
	return isV2AgeRange(range) ? range : null;
};
