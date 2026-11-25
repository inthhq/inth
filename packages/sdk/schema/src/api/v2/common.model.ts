/**
 * Shared pieces of the contract-2 wire (api.md §§3–4). Objects are parsed
 * loosely: unknown fields are dropped, so a newer backend can add fields
 * without breaking an older SDK.
 */

import {
	ACTIVITIES,
	ACTORS,
	PURPOSES,
	REQUIREMENTS,
} from '@inth/policy-packs/vocabulary';
import * as v from 'valibot';

import { isV2AgeRange } from './age.model';

export const v2PurposeSchema = v.picklist(PURPOSES);
export const v2ActivitySchema = v.picklist(ACTIVITIES);
export const v2RequirementSchema = v.picklist(REQUIREMENTS);
export const v2ActorSchema = v.picklist(ACTORS);
export const v2ScopeSchema = v.picklist(['device', 'known-person']);

/** `${artifactType}:${digest}`. */
export const v2HashSchema = v.pipe(
	v.string(),
	v.regex(/^[a-z][a-z-]*:[^\s:]+$/u)
);

const INSTANT =
	/^(?<y>\d{4})-(?<mo>\d{2})-(?<d>\d{2})T(?<h>\d{2}):(?<mi>\d{2}):(?<s>\d{2})(?:\.\d{1,9})?Z$/u;

/** A real calendar date and time of day: no 30 February, hour 25 or minute 60. */
const isCalendarInstant = function isCalendarInstant(value: string): boolean {
	const g = INSTANT.exec(value)?.groups;
	if (g === undefined) {
		return false;
	}
	const [y, mo, d, h, mi, s] = [g.y, g.mo, g.d, g.h, g.mi, g.s].map(Number) as [
		number,
		number,
		number,
		number,
		number,
		number,
	];
	// Date.UTC reads years 0–99 as 1900–1999: the year is set with the date, so 0000-02-29 stays a leap day.
	const date = new Date(0);
	date.setUTCFullYear(y, mo - 1, d);
	date.setUTCHours(h, mi, s);
	return (
		date.getUTCMonth() === mo - 1 &&
		date.getUTCDate() === d &&
		date.getUTCHours() === h &&
		date.getUTCMinutes() === mi &&
		date.getUTCSeconds() === s
	);
};

/** UTC RFC 3339 instant. */
export const v2InstantSchema = v.pipe(
	v.string(),
	v.regex(INSTANT),
	v.check(isCalendarInstant, 'Not a UTC calendar instant')
);

/** ISO 8601 calendar period. */
export const v2PeriodSchema = v.pipe(
	v.string(),
	v.regex(
		/^P(?!$)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/u
	)
);

/** Opaque revision string; `root` for a subject with no events. */
export const v2RevisionSchema = v.pipe(v.string(), v.minLength(1));

/**
 * A widened range in a response; `{}` is every age (api.md §3.2), which only
 * the query parameter cannot carry.
 */
export const v2AgeRangeSchema = v.pipe(
	// valibot's object takes `[]` and projects it to `{}`, every age.
	v.custom<Record<string, unknown>>(
		(input) =>
			typeof input === 'object' && input !== null && !Array.isArray(input),
		'Not an age range object'
	),
	v.object({
		atLeast: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
		below: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	}),
	v.check(
		(r) =>
			(r.atLeast === undefined && r.below === undefined) || isV2AgeRange(r),
		'Not a whole-year age range'
	)
);

export const v2AgeInputSchema = v.union([
	v.literal('unknown'),
	v2AgeRangeSchema,
]);

/** `{ token, issuedAt, expiresAt }`, minted per response (api.md §3.3). */
export const v2ContextSchema = v.object({
	expiresAt: v2InstantSchema,
	issuedAt: v2InstantSchema,
	token: v.pipe(v.string(), v.minLength(1)),
});

export type V2Context = v.InferOutput<typeof v2ContextSchema>;
