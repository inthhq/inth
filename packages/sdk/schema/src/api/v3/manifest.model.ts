/**
 * Manifest mode for schema 3: `GET /v1/consent/manifest` is a pre-resolved
 * table, rows `[territory, ageCell, policyHash]` that hold from `issuedAt`
 * to `validUntil` (or without expiry when `validUntil` is `null`), with the
 * deduplicated policies by hash and normalized inline wording.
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

/**
 * One slot value for a language in `manifest.wording.languages`:
 * - a plain string when `sourceLang === lang`,
 * - `[text, sourceLang]` when the slot fell back to another language, or
 * - `null` when the slot is absent for this language.
 */
export const v3ManifestWordingValueSchema = v.union([
	v.null_(),
	v.string(),
	v.tuple([v.string(), v.pipe(v.string(), v.minLength(1))]),
]);

export type V3ManifestWordingValue = v.InferOutput<
	typeof v3ManifestWordingValueSchema
>;

/**
 * One sparse slot override in a non-default template set:
 * - a plain string when `locked` matches the base set and `sourceLang === lang`,
 * - `[text, locked, sourceLang]` when `locked` or `sourceLang` differs, or
 * - `null` when the override set omits a slot present in the default set.
 */
export const v3ManifestWordingOverrideValueSchema = v.union([
	v.null_(),
	v.string(),
	v.tuple([v.string(), v.boolean(), v.pipe(v.string(), v.minLength(1))]),
]);

export type V3ManifestWordingOverrideValue = v.InferOutput<
	typeof v3ManifestWordingOverrideValueSchema
>;

/** Sparse per-region template set overrides relative to the manifest's default template set. */
export const v3ManifestWordingOverrideSetSchema = v.strictObject({
	languagePlaceholders: v.optional(
		v.record(
			v.pipe(v.string(), v.minLength(1)),
			v.record(v.string(), v.array(v.string()))
		)
	),
	languages: v.record(
		v.pipe(v.string(), v.minLength(1)),
		v.record(
			v.pipe(v.string(), v.minLength(1)),
			v3ManifestWordingOverrideValueSchema
		)
	),
	placeholders: v.optional(v.record(v.string(), v.array(v.string()))),
});

export type V3ManifestWordingOverrideSet = v.InferOutput<
	typeof v3ManifestWordingOverrideSetSchema
>;

/**
 * Manifest wording reference with optional inline normalized wording data.
 * When `slots` and `languages` are present, servers resolve wording in memory
 * with zero network fetches to `/v1/consent/wording`.
 */
export const v3WordingRefSchema = v.strictObject({
	default: v.pipe(v.string(), v.minLength(1)),
	languagePlaceholders: v.optional(
		v.record(
			v.pipe(v.string(), v.minLength(1)),
			v.record(v.string(), v.array(v.string()))
		)
	),
	languages: v.optional(
		v.record(
			v.pipe(v.string(), v.minLength(1)),
			v.array(v3ManifestWordingValueSchema)
		)
	),
	locked: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
	offer: v.array(v.pipe(v.string(), v.minLength(1))),
	overrides: v.optional(
		v.record(v3HashSchema, v3ManifestWordingOverrideSetSchema)
	),
	placeholders: v.optional(v.record(v.string(), v.array(v.string()))),
	slots: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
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
