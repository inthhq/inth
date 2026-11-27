/**
 * `POST /v1/consent/impressions` for schema 3. Reports a first-layer
 * experiment impression using only what the client can truthfully claim from
 * its own policies session state (`subjectId`, `property`, `experiment`,
 * `shown`, optional `sdk` and `journey`).
 */

import * as v from 'valibot';

import { v3CommandBatchExperimentSchema } from './commands.model';
import { v3AgeParamSchema, v3HashSchema } from './common.model';

/** Maximum byte size of a `POST /v1/consent/impressions` body (4 KiB). */
export const V3_IMPRESSION_MAX_BYTES = 4 * 1024;

/** What the visitor was shown when an experiment's first layer appeared. */
export const v3ImpressionShownSchema = v.strictObject({
	age: v3AgeParamSchema,
	artifact: v3HashSchema,
	language: v.pipe(v.string(), v.minLength(1)),
	policy: v3HashSchema,
	territory: v.nullable(v.string()),
});
export type V3ImpressionShown = v.InferOutput<typeof v3ImpressionShownSchema>;

/** Optional consent journey link carried on a first-layer impression. */
export const v3ImpressionJourneySchema = v.strictObject({
	id: v.pipe(v.string(), v.uuid()),
	scope: v.picklist(['page', 'tab']),
});
export type V3ImpressionJourney = v.InferOutput<
	typeof v3ImpressionJourneySchema
>;

/** `POST /v1/consent/impressions` request body: ≤ 4 KiB. */
export const v3ImpressionRequestSchema = v.strictObject({
	experiment: v3CommandBatchExperimentSchema,
	journey: v.optional(v3ImpressionJourneySchema),
	property: v.nullable(v.string()),
	sdk: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(128))),
	shown: v3ImpressionShownSchema,
	subjectId: v.pipe(v.string(), v.minLength(1)),
});
export type V3ImpressionRequest = v.InferOutput<
	typeof v3ImpressionRequestSchema
>;

export const parseV3ImpressionRequest = (input: unknown): V3ImpressionRequest =>
	v.parse(v3ImpressionRequestSchema, input);

export const safeParseV3ImpressionRequest = (input: unknown) =>
	v.safeParse(v3ImpressionRequestSchema, input);
