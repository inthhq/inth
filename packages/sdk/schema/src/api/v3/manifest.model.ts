/**
 * Manifest mode for schema 3: `GET /v1/consent/manifest` is a pre-resolved
 * table, rows `[territory, ageCell, policyHash]` that hold from `issuedAt`
 * to `validUntil` (or without expiry when `validUntil` is `null`), with the
 * policies by hash and a wording reference (no wording text).
 */

import * as v from 'valibot';

import { brandingSchema } from '../../shared/branding.model';
import { v3HashSchema, v3InstantSchema } from './common.model';
import {
	v3ArtifactSchema,
	v3EnvelopeInputsSchema,
	v3PolicySchema,
} from './init.model';

/** The territory a fallback row stands for. */
export const V3_FALLBACK_TERRITORY = '*fallback';

/** Reference to wording fetched separately from `/v1/consent/wording`. */
export const v3WordingRefSchema = v.strictObject({
	default: v.pipe(v.string(), v.minLength(1)),
	offer: v.array(v.pipe(v.string(), v.minLength(1))),
	templateSet: v3HashSchema,
});

export type V3WordingRef = v.InferOutput<typeof v3WordingRefSchema>;

export const v3ManifestSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	artifact: v3ArtifactSchema,
	branding: v.optional(brandingSchema),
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
	/** Present when this project is an unclaimed temporary sandbox. */
	unclaimed: v.optional(
		v.object({
			expiresAt: v.string(),
		})
	),
	/** `null` when no row in the table changes later. */
	validUntil: v.nullable(v3InstantSchema),
	wording: v3WordingRefSchema,
});

export type V3Manifest = v.InferOutput<typeof v3ManifestSchema>;

export const parseV3Manifest = (input: unknown): V3Manifest =>
	v.parse(v3ManifestSchema, input);
