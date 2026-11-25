/**
 * Manifest mode for contract 2 (api.md §3.4): `GET /v1/consent/manifest`
 * is a pre-resolved table, rows `[territory, ageCell, policyHash]` that
 * hold from `issuedAt` to `validUntil`, with the policies by hash. It
 * carries no context token, so it is shared-cacheable whole. Before a
 * write the client asks `GET /v1/consent/context` (the init parameters)
 * for the token, the bound resolution and the server's policy hash.
 */

import * as v from 'valibot';

import { v2ContextSchema, v2HashSchema, v2InstantSchema } from './common.model';
import {
	v2ArtifactSchema,
	v2EnvelopeInputsSchema,
	v2PolicySchema,
	v2ResolutionSchema,
	v2WordingSchema,
} from './init.model';

/** The territory a fallback row stands for. */
export const V2_FALLBACK_TERRITORY = '*fallback';

export const v2ManifestSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	artifact: v2ArtifactSchema,
	contextIssuer: v.optional(v.string(), '/v1/consent/context'),
	envelopeInputs: v2EnvelopeInputsSchema,
	issuedAt: v2InstantSchema,
	policies: v.record(v2HashSchema, v2PolicySchema),
	schema: v.literal(2),
	/** Carried over from contract 1 unchanged. */
	scriptRegistry: v.optional(v.unknown()),
	/** `[territory, ageCell, policyHash]`; the age cell in the `age` parameter encoding. */
	table: v.array(v.tuple([v.string(), v.string(), v2HashSchema])),
	/** Containment: each territory's parent, and whether it splits further. */
	territories: v.record(
		v.string(),
		v.object({
			parent: v.optional(v.string()),
			split: v.optional(v.boolean()),
		})
	),
	validUntil: v2InstantSchema,
	wording: v2WordingSchema,
});

export const v2ContextResponseSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	context: v2ContextSchema,
	policyHash: v2HashSchema,
	resolution: v2ResolutionSchema,
	serverTime: v2InstantSchema,
});

export type V2Manifest = v.InferOutput<typeof v2ManifestSchema>;
export type V2ContextResponse = v.InferOutput<typeof v2ContextResponseSchema>;

export const parseV2Manifest = (input: unknown): V2Manifest =>
	v.parse(v2ManifestSchema, input);

export const parseV2ContextResponse = (input: unknown): V2ContextResponse =>
	v.parse(v2ContextResponseSchema, input);
