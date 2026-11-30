/**
 * Shared pieces of the schema-3 wire. Objects are parsed loosely: unknown
 * fields are dropped, so a newer backend can add fields without breaking an
 * older SDK.
 */

import {
	ACTIVITIES,
	ACTORS,
	ADAPTER_KINDS,
	ADAPTER_VERSION_PATTERN,
	OPTIONAL_PURPOSES,
	PURPOSES,
	REQUIREMENTS,
} from '@inth/policy-packs/vocabulary';
import * as v from 'valibot';

import { isV3AgeRange, parseAgeParam } from './age.model';

/** Route paths below the project URL for schema 3. */
export const V3_ROUTES = {
	commands: '/v1/consent/commands',
	impressions: '/v1/consent/impressions',
	init: '/v1/consent/init',
	manifest: '/v1/consent/manifest',
	state: '/v1/consent/state',
	wording: '/v1/consent/wording',
} as const;

export const v3PurposeSchema = v.picklist(PURPOSES);
export const v3OptionalPurposeSchema = v.picklist(OPTIONAL_PURPOSES);
export const v3ActivitySchema = v.picklist(ACTIVITIES);
export const v3RequirementSchema = v.picklist(REQUIREMENTS);
export const v3ActorSchema = v.picklist(ACTORS);
export const v3AdapterKindSchema = v.picklist(ADAPTER_KINDS);
/** Short version token on an adapter record (`1`, `2.2`). */
export const v3AdapterVersionSchema = v.pipe(
	v.string(),
	v.regex(ADAPTER_VERSION_PATTERN, 'Expected a short version token')
);
export const v3ScopeSchema = v.picklist(['device', 'known-person']);

/** `${artifactType}:${digest}`. */
export const v3HashSchema = v.pipe(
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
export const v3InstantSchema = v.pipe(
	v.string(),
	v.regex(INSTANT),
	v.check(isCalendarInstant, 'Not a UTC calendar instant')
);

/** ISO 8601 calendar period. */
export const v3PeriodSchema = v.pipe(
	v.string(),
	v.regex(
		/^P(?!$)(?:\d+Y)?(?:\d+M)?(?:\d+W)?(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/u
	)
);

/** Opaque revision string; `root` for a subject with no events. */
export const v3RevisionSchema = v.pipe(v.string(), v.minLength(1));

/** Server-confirmed revision: `'root'` or `'r<digits>'` (never `'pending:'`). */
export const v3ConfirmedRevisionSchema = v.pipe(
	v.string(),
	v.regex(/^(?:root|r\d+)$/u, 'Not a confirmed revision')
);

/**
 * A widened range in a response; `{}` is every age, which only the query
 * parameter cannot carry.
 */
export const v3AgeRangeSchema = v.pipe(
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
			(r.atLeast === undefined && r.below === undefined) || isV3AgeRange(r),
		'Not a whole-year age range'
	)
);

export const v3AgeInputSchema = v.union([
	v.literal('unknown'),
	v3AgeRangeSchema,
]);

/** Age cell encoded in the `age` query parameter grammar (`unknown`, `13-16`, `16-`, `-13`). */
export const v3AgeParamSchema = v.pipe(
	v.string(),
	v.check((value) => parseAgeParam(value) !== null, 'Not an age parameter')
);
