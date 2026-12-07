/**
 * `POST /v1/consent/commands` for schema 3. Every act is one command; the
 * client sends them in batches whose `shown` block names what the visitor
 * was shown, with no context token.
 */

import type {
	Activity as V3Activity,
	Purpose as V3Purpose,
} from '@inth/policies/types';
import * as v from 'valibot';

import {
	v3ActivitySchema,
	v3AdapterKindSchema,
	v3AdapterVersionSchema,
	v3AgeParamSchema,
	v3ConfirmedRevisionSchema,
	v3HashSchema,
	v3InstantSchema,
	v3PurposeSchema,
	v3RevisionSchema,
	v3ScopeSchema,
} from './common.model';
import { v3StateSchema } from './state.model';

export const v3ActionSchema = v.picklist([
	'grant',
	'refuse',
	'withdraw',
	'object',
	'opt-out',
	'limit',
	'opt-back-in',
	'acknowledge',
	'dismiss',
	'signal',
	'respond',
]);
export type V3Action = v.InferOutput<typeof v3ActionSchema>;

export const v3CommandKindSchema = v.picklist([
	'consent.saved',
	'notice.acknowledged',
	'prompt.dismissed',
	'opt_out.recorded',
	'opt_out.opted_back_in',
	'signal.applied',
]);
export type V3CommandKind = v.InferOutput<typeof v3CommandKindSchema>;

/** `purpose:<p>` | `operation:<key>` | `right:<id>` | `notice:<scope>` | `prompt` | `request:<id>`. */
export type V3CommandTarget =
	| `purpose:${V3Purpose}`
	| `operation:${string}`
	| `right:${string}`
	| `notice:${'device' | 'known-person'}`
	| 'prompt'
	| `request:${string}`;

export const v3CommandTargetSchema = v.pipe(
	v.string(),
	v.regex(
		/^(?:purpose:(?:necessary|functionality|experience|analytics|marketing)|operation:\S+|right:\S+|notice:(?:device|known-person)|prompt|request:\S+)$/u
	)
) as v.GenericSchema<string, V3CommandTarget>;

export type V3Scope = 'device' | 'known-person';

export const v3ActorInfoSchema = v.strictObject({
	authorization: v.optional(
		v.strictObject({
			kind: v.picklist(['signed-permission', 'guardian', 'account']),
			ref: v.string(),
		})
	),
	confirmedBy: v.optional(v.picklist(['subject', 'guardian'])),
	preparedBy: v.optional(v.literal('agent')),
	type: v.picklist([
		'subject',
		'guardian',
		'agent',
		'business',
		'operator',
		'system',
	]),
});
export type V3Actor = v.InferOutput<typeof v3ActorInfoSchema>;

/** One decision a command carries; a separate grant names its activity. */
export const v3DecisionSchema = v.strictObject({
	activity: v.optional(v3ActivitySchema),
	constraintSources: v.array(v.string()),
	operation: v.string(),
	purpose: v3PurposeSchema,
	value: v.boolean(),
});
export type V3Decision = v.InferOutput<typeof v3DecisionSchema>;

export const v3WordingVariableSchema = v.variant('kind', [
	v.strictObject({ kind: v.literal('text'), value: v.string() }),
	v.strictObject({
		kind: v.literal('count'),
		plural: v.picklist(['zero', 'one', 'two', 'few', 'many', 'other']),
		value: v.number(),
	}),
	v.strictObject({
		formatted: v.string(),
		kind: v.literal('date'),
		value: v.string(),
	}),
]);
export type V3WordingVariable = v.InferOutput<typeof v3WordingVariableSchema>;

export const v3CodeLabelSchema = v.strictObject({
	nfc: v.optional(v.literal(false)),
	slot: v.string(),
	source: v.literal('code'),
	text: v.nullable(v.string()),
});
export type V3CodeLabel = v.InferOutput<typeof v3CodeLabelSchema>;

export const v3CommandWordingSchema = v.strictObject({
	codeLabels: v.array(v3CodeLabelSchema),
	language: v.string(),
	slots: v.array(v.string()),
	templateSet: v3HashSchema,
	variables: v.record(v.string(), v3WordingVariableSchema),
});
export type V3CommandWording = v.InferOutput<typeof v3CommandWordingSchema>;

/** Maximum character length of `nativeInput` and `output` on a wire adapter record. */
export const V3_ADAPTER_RECORD_MAX_CHARS = 16_384;
/** Maximum number of adapter records on a single wire command. */
export const V3_COMMAND_MAX_ADAPTERS = 8;

const v3AdapterStringSchema = v.pipe(
	v.string(),
	v.maxLength(V3_ADAPTER_RECORD_MAX_CHARS)
);

export const v3AdapterRecordSchema = v.strictObject({
	kind: v3AdapterKindSchema,
	nativeInput: v.nullable(v3AdapterStringSchema),
	output: v3AdapterStringSchema,
	version: v3AdapterVersionSchema,
});
export type V3AdapterRecord = v.InferOutput<typeof v3AdapterRecordSchema>;

export const v3CommandAdaptersSchema = v.pipe(
	v.array(v3AdapterRecordSchema),
	v.maxLength(V3_COMMAND_MAX_ADAPTERS)
);

export const safeParseV3CommandAdapters = (input: unknown) =>
	v.safeParse(v3CommandAdaptersSchema, input);

/** One command as the SDK sends it. */
export const v3WireCommandSchema = v.pipe(
	v.strictObject({
		action: v3ActionSchema,
		actor: v3ActorInfoSchema,
		adapters: v.optional(v3CommandAdaptersSchema),
		bindings: v.optional(
			v.array(v.strictObject({ activity: v3ActivitySchema, right: v.string() }))
		),
		control: v.optional(v.string()),
		decisions: v.optional(v.array(v3DecisionSchema)),
		envelope: v.optional(v3HashSchema),
		expectedRevision: v3RevisionSchema,
		idempotencyKey: v.pipe(v.string(), v.minLength(1)),
		kind: v3CommandKindSchema,
		/** `notice.acknowledged` only: the notice version acknowledged (`notice:…`). */
		notice: v.optional(v3HashSchema),
		occurredAt: v3InstantSchema,
		requestId: v.pipe(v.string(), v.minLength(1)),
		right: v.optional(v.string()),
		scope: v3ScopeSchema,
		signal: v.optional(v.literal('gpc')),
		source: v.optional(
			v.picklist([
				'banner',
				'dialog',
				'widget',
				'custom-ui',
				'agent-tool',
				'signal',
			])
		),
		step: v.optional(v.picklist([1, 2])),
		target: v3CommandTargetSchema,
		viewRevision: v.optional(v3RevisionSchema),
		wording: v.optional(v3CommandWordingSchema),
	}),
	v.check(
		(c) =>
			c.kind === 'notice.acknowledged'
				? c.notice !== undefined
				: c.notice === undefined,
		'notice is required on notice.acknowledged and forbidden on other command kinds'
	)
);
export interface V3WireCommand {
	kind: V3CommandKind;
	action: V3Action;
	target: V3CommandTarget;
	scope: V3Scope;
	idempotencyKey: string;
	requestId: string;
	expectedRevision: string;
	occurredAt: string;
	actor: V3Actor;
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
	decisions?: V3Decision[];
	wording?: V3CommandWording;
	/** `notice.acknowledged` only: the notice version acknowledged (`notice:…`). */
	notice?: string;
	right?: string;
	step?: 1 | 2;
	signal?: 'gpc';
	bindings?: { activity: V3Activity; right: string }[];
	adapters?: V3AdapterRecord[];
}

/** Maximum number of request ids in `shown.pending` (matches the outbox act limit). */
export const V3_SHOWN_MAX_PENDING = 500;

/** Revisions per scope in the state the batch's view was built from. */
export const v3ShownRevisionsSchema = v.strictObject({
	device: v3ConfirmedRevisionSchema,
	'known-person': v3ConfirmedRevisionSchema,
});
export type V3ShownRevisions = v.InferOutput<typeof v3ShownRevisionsSchema>;

/** What the visitor was shown when this batch's commands were built. */
export const v3ShownSchema = v.strictObject({
	age: v3AgeParamSchema,
	artifact: v3HashSchema,
	language: v.pipe(v.string(), v.minLength(1)),
	pending: v.pipe(
		v.array(v.pipe(v.string(), v.minLength(1))),
		v.maxLength(V3_SHOWN_MAX_PENDING)
	),
	policy: v3HashSchema,
	revisions: v3ShownRevisionsSchema,
	territory: v.nullable(v.string()),
});
export type V3Shown = v.InferOutput<typeof v3ShownSchema>;

export const V3_BATCH_MAX_COMMANDS = 20;
export const V3_BATCH_MAX_BYTES = 32 * 1024;
/** A larger `envelopeBody` fails the whole batch with `422 invalid_command`. */
export const V3_ENVELOPE_BODY_MAX_BYTES = 16 * 1024;
/** Longest experiment id or arm name carried on a command batch. */
export const V3_EXPERIMENT_MAX_CHARS = 128;

/** Experiment arm attribution on a command batch, outside the command digest. */
export const v3CommandBatchExperimentSchema = v.strictObject({
	arm: v.pipe(v.string(), v.minLength(1), v.maxLength(V3_EXPERIMENT_MAX_CHARS)),
	id: v.pipe(v.string(), v.minLength(1), v.maxLength(V3_EXPERIMENT_MAX_CHARS)),
});
export type V3CommandBatchExperiment = v.InferOutput<
	typeof v3CommandBatchExperimentSchema
>;

/** The request body. 1..20 commands, ≤ 32 KiB, applied in order. */
export const v3CommandBatchSchema = v.strictObject({
	commands: v.pipe(
		v.array(v3WireCommandSchema),
		v.minLength(1),
		v.maxLength(V3_BATCH_MAX_COMMANDS)
	),
	envelopeBody: v.optional(v.unknown()),
	experiment: v.optional(v3CommandBatchExperimentSchema),
	identityToken: v.optional(v.string()),
	observedSignals: v.array(v.literal('gpc')),
	property: v.nullable(v.string()),
	sdk: v.pipe(v.string(), v.minLength(1)),
	shown: v3ShownSchema,
	subjectId: v.pipe(v.string(), v.minLength(1)),
});

export interface V3CommandBatch {
	subjectId: string;
	property: string | null;
	shown: V3Shown;
	sdk: string;
	identityToken?: string;
	experiment?: V3CommandBatchExperiment;
	observedSignals: 'gpc'[];
	envelopeBody?: unknown;
	commands: V3WireCommand[];
}

export const parseV3CommandBatch = (input: unknown): V3CommandBatch =>
	v.parse(v3CommandBatchSchema, input);

export const v3CommandResultSchema = v.variant('status', [
	v.object({
		effective: v.boolean(),
		eventId: v.string(),
		idempotencyKey: v.string(),
		receipt: v.optional(v.nullable(v.string())),
		resultingRevision: v3RevisionSchema,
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

export const v3CommandsResponseSchema = v.object({
	/** Digest of the release now in force, present only when it differs from `shown.artifact`. */
	currentArtifact: v.optional(v3HashSchema),
	results: v.array(v3CommandResultSchema),
	state: v3StateSchema,
});

export type V3CommandResult = v.InferOutput<typeof v3CommandResultSchema>;
export type V3CommandsResponse = v.InferOutput<typeof v3CommandsResponseSchema>;

export const parseV3CommandsResponse = (input: unknown): V3CommandsResponse =>
	v.parse(v3CommandsResponseSchema, input);
