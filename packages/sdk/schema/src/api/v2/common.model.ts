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

/** UTC RFC 3339 instant. */
export const v2InstantSchema = v.pipe(
	v.string(),
	v.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u)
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

export const v2AgeRangeSchema = v.object({
	atLeast: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	below: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
});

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
