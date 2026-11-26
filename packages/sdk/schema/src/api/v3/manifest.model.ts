/**
 * Manifest mode for schema 3: `GET /v1/consent/manifest` is a pre-resolved
 * table, rows `[territory, ageCell, policyHash]` that hold from `issuedAt`
 * to `validUntil`, with the policies by hash. Schema 3 has no context token
 * and no `/v1/consent/context` route.
 */

import * as v from 'valibot';

import { v3HashSchema, v3InstantSchema } from './common.model';
import {
	v3ArtifactSchema,
	v3EnvelopeInputsSchema,
	v3PolicySchema,
	v3WordingSchema,
} from './init.model';

/** The territory a fallback row stands for. */
export const V3_FALLBACK_TERRITORY = '*fallback';

export const v3ManifestSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	artifact: v3ArtifactSchema,
	envelopeInputs: v3EnvelopeInputsSchema,
	issuedAt: v3InstantSchema,
	policies: v.record(v3HashSchema, v3PolicySchema),
	schema: v.literal(3),
	scriptRegistry: v.optional(v.unknown()),
	/** `[territory, ageCell, policyHash]`; the age cell in the `age` parameter encoding. */
	table: v.array(v.tuple([v.string(), v.string(), v3HashSchema])),
	/** Containment: each territory's parent, and whether it splits further. */
	territories: v.record(
		v.string(),
		v.object({
			parent: v.optional(v.string()),
			split: v.optional(v.boolean()),
		})
	),
	validUntil: v3InstantSchema,
	wording: v3WordingSchema,
});

export type V3Manifest = v.InferOutput<typeof v3ManifestSchema>;

export const parseV3Manifest = (input: unknown): V3Manifest =>
	v.parse(v3ManifestSchema, input);
