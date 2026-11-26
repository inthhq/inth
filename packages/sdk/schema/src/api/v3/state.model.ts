/**
 * Subject state for schema 3, returned by `POST /v1/consent/state` and by
 * every `POST /v1/consent/commands` response. It carries act instants, never
 * policy-relative deadlines: the client computes expiry and refusal memory
 * from the current policy.
 */

import * as v from 'valibot';

import {
	v3ActivitySchema,
	v3HashSchema,
	v3InstantSchema,
	v3PurposeSchema,
	v3RevisionSchema,
	v3ScopeSchema,
} from './common.model';

/** Last server-confirmed revision per scope (`known-person` is `'root'` without proven identity). */
export const v3StateRevisionsSchema = v.object({
	device: v3RevisionSchema,
	'known-person': v3RevisionSchema,
});
export type V3StateRevisions = v.InferOutput<typeof v3StateRevisionsSchema>;

export const v3StateSchema = v.object({
	grants: v.array(
		v.object({
			activity: v.optional(v3ActivitySchema),
			actor: v.picklist(['subject', 'guardian', 'agent']),
			at: v3InstantSchema,
			eventId: v.string(),
			legacy: v.boolean(),
			operation: v.string(),
			purpose: v3PurposeSchema,
			scope: v3ScopeSchema,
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
			scope: v3ScopeSchema,
			target: v.string(),
		})
	),
	pendingLifts: v.array(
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
			scope: v3ScopeSchema,
		})
	),
	revision: v3RevisionSchema,
	revisions: v3StateRevisionsSchema,
	rights: v.array(
		v.object({
			eventId: v.string(),
			exercisedAt: v3InstantSchema,
			right: v.string(),
			scope: v3ScopeSchema,
		})
	),
	signals: v.array(
		v.object({
			activity: v3ActivitySchema,
			firstSeenAt: v3InstantSchema,
			liftedAt: v.nullable(v3InstantSchema),
			liftedRevision: v.nullable(v3RevisionSchema),
			right: v.string(),
			scope: v3ScopeSchema,
			signal: v.literal('gpc'),
			status: v.picklist(['active', 'lifted', 'clear']),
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
		grants: [],
		notices: [],
		objections: [],
		pendingLifts: [],
		refusals: [],
		revision: 'root',
		revisions: { device: 'root', 'known-person': 'root' },
		rights: [],
		signals: [],
	};
};

export const parseV3StateResponse = (input: unknown): V3StateResponse =>
	v.parse(v3StateResponseSchema, input);
