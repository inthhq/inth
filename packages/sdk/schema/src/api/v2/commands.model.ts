/**
 * `POST /v1/consent/commands` (api.md §4.1, §4.11). Every act is one
 * command; the client sends them in batches whose wrapper fields bind every
 * command in the batch.
 */

import type {
	Activity as V2Activity,
	Purpose as V2Purpose,
} from '@inth/policy-packs/types';
import * as v from 'valibot';

import { v2ContextSchema, v2RevisionSchema } from './common.model';
import { v2StateSchema } from './state.model';

export type V2Action =
	| 'grant'
	| 'refuse'
	| 'withdraw'
	| 'object'
	| 'opt-out'
	| 'limit'
	| 'lift'
	| 'acknowledge'
	| 'dismiss'
	| 'signal'
	| 'respond';

export type V2CommandKind =
	| 'consent.saved'
	| 'notice.acknowledged'
	| 'prompt.dismissed'
	| 'opt_out.recorded'
	| 'opt_out.lifted'
	| 'signal.applied';

/** `purpose:<p>` | `operation:<key>` | `right:<id>` | `notice:<scope>` | `prompt` | `request:<id>`. */
export type V2CommandTarget =
	| `purpose:${V2Purpose}`
	| `operation:${string}`
	| `right:${string}`
	| `notice:${'device' | 'known-person'}`
	| 'prompt'
	| `request:${string}`;

export type V2Scope = 'device' | 'known-person';

export interface V2Actor {
	type: 'subject' | 'guardian' | 'agent' | 'business' | 'operator' | 'system';
	preparedBy?: 'agent';
	confirmedBy?: 'subject' | 'guardian';
	authorization?: {
		kind: 'signed-permission' | 'guardian' | 'account';
		ref: string;
	};
}

/** One decision a command carries; a separate grant names its activity (D23). */
export interface V2Decision {
	operation: string;
	purpose: V2Purpose;
	activity?: V2Activity;
	value: boolean;
	constraintSources: string[];
}

export type V2WordingVariable =
	| { kind: 'text'; value: string }
	| {
			kind: 'count';
			value: number;
			plural: 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
	  }
	| { kind: 'date'; value: string; formatted: string };

export interface V2CodeLabel {
	slot: string;
	text: string | null;
	source: 'code';
	nfc?: false;
}

export interface V2CommandWording {
	templateSet: string;
	language: string;
	variables: Record<string, V2WordingVariable>;
	slots: string[];
	codeLabels: V2CodeLabel[];
}

export interface V2AdapterRecord {
	kind: string;
	version: string;
	nativeInput: string | null;
	output: string;
}

/** One command as the SDK sends it (api.md §4.1). */
export interface V2WireCommand {
	kind: V2CommandKind;
	action: V2Action;
	target: V2CommandTarget;
	scope: V2Scope;
	idempotencyKey: string;
	requestId: string;
	expectedRevision: string;
	occurredAt: string;
	actor: V2Actor;
	source?:
		| 'banner'
		| 'dialog'
		| 'widget'
		| 'custom-ui'
		| 'agent-tool'
		| 'signal';
	control?: string;
	envelope?: string;
	viewRevision?: string;
	decisions?: V2Decision[];
	wording?: V2CommandWording;
	/** `notice.acknowledged` only: the notice version acknowledged (`notice:…`). */
	notice?: string;
	right?: string;
	step?: 1 | 2;
	signal?: 'gpc';
	bindings?: { activity: V2Activity; right: string }[];
	adapters?: V2AdapterRecord[];
}

/** The request body. 1..20 commands, ≤ 32 KiB, applied in order. */
export interface V2CommandBatch {
	subjectId: string;
	property: string | null;
	contextToken: string | null;
	sdk: string;
	identityToken?: string;
	observedSignals: 'gpc'[];
	envelopeBody?: unknown;
	commands: V2WireCommand[];
}

export const V2_BATCH_MAX_COMMANDS = 20;
export const V2_BATCH_MAX_BYTES = 32 * 1024;
/** A larger `envelopeBody` fails the whole batch with `422 invalid_command` (api.md §3.9). */
export const V2_ENVELOPE_BODY_MAX_BYTES = 16 * 1024;

export const v2CommandResultSchema = v.variant('status', [
	v.object({
		effective: v.boolean(),
		eventId: v.string(),
		idempotencyKey: v.string(),
		receipt: v.optional(v.nullable(v.string())),
		resultingRevision: v2RevisionSchema,
		status: v.picklist(['recorded', 'replayed']),
		verification: v.picklist([
			'verified',
			'mismatch',
			'legacy',
			'unverifiable',
		]),
		verificationReason: v.optional(v.nullable(v.string())),
	}),
	v.object({
		code: v.string(),
		idempotencyKey: v.string(),
		status: v.literal('refused'),
	}),
]);

export const v2CommandsResponseSchema = v.object({
	context: v2ContextSchema,
	results: v.array(v2CommandResultSchema),
	state: v2StateSchema,
});

export type V2CommandResult = v.InferOutput<typeof v2CommandResultSchema>;
export type V2CommandsResponse = v.InferOutput<typeof v2CommandsResponseSchema>;

export const parseV2CommandsResponse = (input: unknown): V2CommandsResponse =>
	v.parse(v2CommandsResponseSchema, input);
