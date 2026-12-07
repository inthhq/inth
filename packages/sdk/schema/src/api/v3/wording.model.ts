/**
 * `GET /v1/consent/wording?set=<templateSet hash>&lang=<BCP 47 tag>` for
 * schema 3. Returns one wording object in the same shape as `/init`'s
 * `wording`, fetched on demand by manifest-mode clients.
 */

import * as v from 'valibot';

import { v3HashSchema } from './common.model';
import { v3WordingSchema } from './init.model';
import type { V3Wording } from './init.model';

/** `GET /v1/consent/wording` query for schema 3. */
export interface V3WordingQuery {
	/** Template set hash (`template-set:…`) named by the manifest. */
	set: string;
	/** BCP 47 language tag (for example `en`, `fr-CA`). */
	lang: string;
}

export const v3WordingQuerySchema = v.strictObject({
	lang: v.pipe(v.string(), v.minLength(1)),
	set: v3HashSchema,
});

export const v3WordingResponseSchema = v3WordingSchema;

export type V3WordingResponse = V3Wording;

/** Parses a `/v1/consent/wording` response body. */
export const parseV3Wording = (input: unknown): V3WordingResponse =>
	v.parse(v3WordingResponseSchema, input);

/** Like {@link parseV3Wording}, without throwing. */
export const safeParseV3Wording = (input: unknown) =>
	v.safeParse(v3WordingResponseSchema, input);
