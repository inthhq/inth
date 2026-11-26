/**
 * Subject state (api.md §4.11 `State`), returned by `POST /v1/consent/state`
 * and by every `POST /v1/consent/commands` response. It carries act
 * instants, never policy-relative deadlines: the client computes expiry and
 * refusal memory from the current policy.
 */

import * as v from 'valibot';

import {
	v2ActivitySchema,
	v2HashSchema,
	v2InstantSchema,
	v2PurposeSchema,
	v2RevisionSchema,
	v2ScopeSchema,
} from './common.model';

export const v2StateSchema = v.object({
	grants: v.array(
		v.object({
			activity: v.optional(v2ActivitySchema),
			actor: v.picklist(['subject', 'guardian', 'agent']),
			at: v2InstantSchema,
			eventId: v.string(),
			legacy: v.boolean(),
			operation: v.string(),
			purpose: v2PurposeSchema,
			scope: v2ScopeSchema,
		})
	),
	notices: v.array(
		v.object({
			deliveredAt: v2InstantSchema,
			scope: v2ScopeSchema,
			version: v2HashSchema,
			via: v.picklist(['acknowledged', 'envelope']),
		})
	),
	objections: v.array(
		v.object({
			at: v2InstantSchema,
			eventId: v.string(),
			scope: v2ScopeSchema,
			target: v.string(),
		})
	),
	pendingLifts: v.array(
		v.object({
			expiresAt: v2InstantSchema,
			requestId: v.string(),
			right: v.string(),
			scope: v2ScopeSchema,
		})
	),
	refusals: v.array(
		v.object({
			activity: v.optional(v2ActivitySchema),
			at: v2InstantSchema,
			eventId: v.string(),
			migratedVendorDenial: v.boolean(),
			operation: v.string(),
			purpose: v2PurposeSchema,
			scope: v2ScopeSchema,
		})
	),
	revision: v2RevisionSchema,
	rights: v.array(
		v.object({
			eventId: v.string(),
			exercisedAt: v2InstantSchema,
			right: v.string(),
			scope: v2ScopeSchema,
		})
	),
	signals: v.array(
		v.object({
			activity: v2ActivitySchema,
			firstSeenAt: v2InstantSchema,
			liftedAt: v.nullable(v2InstantSchema),
			liftedRevision: v.nullable(v2RevisionSchema),
			right: v.string(),
			scope: v2ScopeSchema,
			signal: v.literal('gpc'),
			status: v.picklist(['active', 'lifted', 'clear']),
		})
	),
});

export type V2State = v.InferOutput<typeof v2StateSchema>;

/** `POST /v1/consent/state` request body. */
export interface V2StateRequest {
	subjectId: string;
	property: string | null;
	identityToken?: string;
}

export const v2StateResponseSchema = v.object({ state: v2StateSchema });

export type V2StateResponse = v.InferOutput<typeof v2StateResponseSchema>;

/** The state of a subject with no events. */
export const emptyV2State = function emptyV2State(): V2State {
	return {
		grants: [],
		notices: [],
		objections: [],
		pendingLifts: [],
		refusals: [],
		revision: 'root',
		rights: [],
		signals: [],
	};
};

export const parseV2StateResponse = (input: unknown): V2StateResponse =>
	v.parse(v2StateResponseSchema, input);
