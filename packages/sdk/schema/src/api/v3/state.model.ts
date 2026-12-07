/**
 * Subject state for schema 3, returned by `POST /v1/consent/state` and by
 * every `POST /v1/consent/commands` response. It carries act instants, never
 * policy-relative deadlines: the client computes expiry and refusal memory
 * from the current policy.
 */

import * as v from 'valibot';

import {
	v3ActivitySchema,
	v3AdapterKindSchema,
	v3AdapterVersionSchema,
	v3HashSchema,
	v3InstantSchema,
	v3PurposeSchema,
	v3RevisionSchema,
	v3ScopeSchema,
} from './common.model';

const v3SeqSchema = v.pipe(v.number(), v.integer(), v.minValue(0));
const v3RequestIdSchema = v.pipe(v.string(), v.minLength(1));

/** Stored adapter record returned per scope on `/v1/consent/state`. */
export const v3StateAdapterRecordSchema = v.object({
	kind: v3AdapterKindSchema,
	nativeInput: v.nullable(v.string()),
	output: v.string(),
	version: v3AdapterVersionSchema,
});
export type V3StateAdapterRecord = v.InferOutput<
	typeof v3StateAdapterRecordSchema
>;

/** Stored adapter records per scope, defaulting to empty arrays. */
export const v3StateAdaptersSchema = v.pipe(
	v.custom<Record<string, unknown>>(
		(input) =>
			typeof input === 'object' && input !== null && !Array.isArray(input),
		'Expected an adapter buckets object'
	),
	v.object({
		device: v.optional(v.array(v3StateAdapterRecordSchema), () => []),
		'known-person': v.optional(v.array(v3StateAdapterRecordSchema), () => []),
	})
);
export type V3StateAdapters = v.InferOutput<typeof v3StateAdaptersSchema>;

/** Last server-confirmed revision per scope (`known-person` is `'root'` without proven identity). */
export const v3StateRevisionsSchema = v.object({
	device: v3RevisionSchema,
	'known-person': v3RevisionSchema,
});
export type V3StateRevisions = v.InferOutput<typeof v3StateRevisionsSchema>;

export const v3StateSchema = v.object({
	adapters: v.optional(v3StateAdaptersSchema, () => ({
		device: [],
		'known-person': [],
	})),
	grants: v.array(
		v.object({
			activity: v.optional(v3ActivitySchema),
			actor: v.picklist(['subject', 'guardian', 'agent']),
			at: v3InstantSchema,
			eventId: v.string(),
			legacy: v.boolean(),
			operation: v.string(),
			purpose: v3PurposeSchema,
			requestId: v3RequestIdSchema,
			scope: v3ScopeSchema,
			seq: v3SeqSchema,
		})
	),
	notices: v.array(
		v.object({
			deliveredAt: v3InstantSchema,
			scope: v3ScopeSchema,
			version: v3HashSchema,
			via: v.picklist(['acknowledged', 'envelope']),
		})
	),
	objections: v.array(
		v.object({
			at: v3InstantSchema,
			eventId: v.string(),
			requestId: v3RequestIdSchema,
			scope: v3ScopeSchema,
			seq: v3SeqSchema,
			target: v.string(),
		})
	),
	pendingOptBackIns: v.array(
		v.object({
			expiresAt: v3InstantSchema,
			requestId: v.string(),
			right: v.string(),
			scope: v3ScopeSchema,
		})
	),
	refusals: v.array(
		v.object({
			activity: v.optional(v3ActivitySchema),
			at: v3InstantSchema,
			eventId: v.string(),
			migratedVendorDenial: v.boolean(),
			operation: v.string(),
			purpose: v3PurposeSchema,
			requestId: v3RequestIdSchema,
			scope: v3ScopeSchema,
			seq: v3SeqSchema,
		})
	),
	revision: v3RevisionSchema,
	revisions: v3StateRevisionsSchema,
	rights: v.array(
		v.object({
			eventId: v.string(),
			exercisedAt: v3InstantSchema,
			requestId: v3RequestIdSchema,
			right: v.string(),
			scope: v3ScopeSchema,
			seq: v3SeqSchema,
		})
	),
	signals: v.array(
		v.object({
			activity: v3ActivitySchema,
			firstSeenAt: v3InstantSchema,
			optedBackInAt: v.nullable(v3InstantSchema),
			optedBackInRevision: v.nullable(v3RevisionSchema),
			requestId: v3RequestIdSchema,
			right: v.string(),
			scope: v3ScopeSchema,
			seq: v3SeqSchema,
			signal: v.literal('gpc'),
			status: v.picklist(['active', 'opted-back-in', 'clear']),
		})
	),
});

export type V3State = v.InferOutput<typeof v3StateSchema>;

/** `POST /v1/consent/state` request body. */
export interface V3StateRequest {
	subjectId: string;
	property: string | null;
	identityToken?: string;
}

export const v3StateResponseSchema = v.object({ state: v3StateSchema });

export type V3StateResponse = v.InferOutput<typeof v3StateResponseSchema>;

/** The state of a subject with no events. */
export const emptyV3State = function emptyV3State(): V3State {
	return {
		adapters: { device: [], 'known-person': [] },
		grants: [],
		notices: [],
		objections: [],
		pendingOptBackIns: [],
		refusals: [],
		revision: 'root',
		revisions: { device: 'root', 'known-person': 'root' },
		rights: [],
		signals: [],
	};
};

export const parseV3StateResponse = (input: unknown): V3StateResponse =>
	v.parse(v3StateResponseSchema, input);

export const safeParseV3StateAdapters = (input: unknown) =>
	v.safeParse(v3StateAdaptersSchema, input);
