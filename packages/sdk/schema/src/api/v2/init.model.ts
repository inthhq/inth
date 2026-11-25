/**
 * `GET /v1/consent/init?sem=2.0` response (api.md §3.2). Subject-free: it
 * carries the resolved policy for the place, age and registration, the
 * envelope inputs, first-layer wording, `ageBounds`, `serverTime` and a
 * context token minted for this response. A body without `schema: 2` is a
 * contract-1 answer and is not parsed here.
 */

import * as v from 'valibot';

import {
	CONSENT_BANNER_EDGES,
	CONSENT_CARD_POSITIONS,
	CONSENT_DRAWER_SIDES,
	CONSENT_EDGE_STYLES,
} from '../../shared/policy/policy-surface';
import {
	v2ActivitySchema,
	v2ActorSchema,
	v2AgeInputSchema,
	v2ContextSchema,
	v2HashSchema,
	v2InstantSchema,
	v2PeriodSchema,
	v2PurposeSchema,
	v2RequirementSchema,
} from './common.model';

/** The semantics level this SDK sends as `sem` (api.md §3.6). */
export const V2_SEMANTICS = '2.0';

const periods = v.optional(v.array(v2PeriodSchema));

/** `ResolvedDuties` (rev 9 §4): period duties are lists. */
export const v2DutiesSchema = v.object({
	agentsGrant: v.optional(v.picklist(['needs-person', 'allowed'])),
	consentMax: periods,
	equalProminence: v.optional(v.boolean()),
	firstLayerFloor: v.optional(v.picklist(['none', 'notice', 'choice'])),
	gpc: v.optional(
		v.array(
			v.object({
				activity: v2ActivitySchema,
				handling: v.picklist(['ignored', 'honored', 'required']),
			})
		)
	),
	invalidateGrantsBefore: v.optional(
		v.record(v2PurposeSchema, v2InstantSchema)
	),
	languageDefault: v.optional(v.string()),
	languagesOffer: v.optional(v.array(v.string())),
	noticeAtCollection: v.optional(v.boolean()),
	noticeRepeat: periods,
	objectionPlacement: v.optional(v.picklist(['settings', 'first-layer'])),
	onClose: v.optional(v.picklist(['nothing', 'refuse'])),
	onContinue: v.optional(v.picklist(['nothing', 'refuse'])),
	pageBlocking: v.optional(v.picklist(['forbidden', 'allowed'])),
	preselected: v.optional(v.picklist(['forbidden', 'allowed'])),
	recordFieldsForbidden: v.optional(
		v.array(v.picklist(['ipAddress', 'userAgent']))
	),
	recordRetentionMax: periods,
	recordRetentionMin: periods,
	refusalMin: periods,
	rejectOnFirstLayer: v.optional(v.boolean()),
	signalStatus: v.optional(v.boolean()),
	unknownAgeAs: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	vendors: v.optional(v.picklist(['none', 'named', 'choice'])),
});

export const v2OperationSchema = v.object({
	alsoServes: v.optional(v.array(v2PurposeSchema)),
	id: v.pipe(v.string(), v.minLength(1)),
	purpose: v2PurposeSchema,
	/** Semantics flags (§10.12); a client lacking one keeps the operation off. */
	requires: v.optional(v.array(v.string())),
	service: v.optional(v.nullable(v.string())),
	synthetic: v.boolean(),
	vendor: v.optional(v.nullable(v.string())),
});

export const v2ConstraintSchema = v.object({
	activity: v2ActivitySchema,
	grantBy: v2ActorSchema,
	operation: v.string(),
	pack: v.string(),
	purpose: v2PurposeSchema,
	requirement: v2RequirementSchema,
	separate: v.boolean(),
	sources: v.array(v.string()),
});

export const v2RightSchema = v.object({
	activities: v.array(v2ActivitySchema),
	agentPermissionMayBeRequired: v.optional(v.boolean()),
	alternativeGroup: v.optional(v.string()),
	icon: v.optional(v.literal('ca-privacy-options')),
	id: v.pipe(v.string(), v.minLength(1)),
	pack: v.string(),
	placement: v.array(
		v.picklist(['persistent-link', 'settings', 'first-layer'])
	),
	scope: v.picklist(['device', 'known-person', 'both']),
	targets: v.array(
		v.object({
			activity: v2ActivitySchema,
			operation: v.string(),
			purpose: v2PurposeSchema,
		})
	),
	titles: v.record(v.string(), v.string()),
	twoStepLift: v.optional(v.boolean()),
});

export const v2NoticeSchema = v.object({
	id: v.string(),
	operations: v.array(v.string()),
	placement: v.picklist(['first-layer', 'persistent-link']),
	scope: v.picklist(['device', 'known-person']),
	version: v2HashSchema,
});

export const v2SignalBindingSchema = v.object({
	activity: v2ActivitySchema,
	handling: v.picklist(['honored', 'required']),
	right: v.string(),
	signal: v.literal('gpc'),
});

export const v2CoverageSchema = v.object({
	entry: v.optional(
		v.object({ from: v2InstantSchema, until: v.optional(v2InstantSchema) })
	),
	status: v.picklist(['active', 'expired', 'fallback', 'unknown']),
	territory: v.nullable(v.string()),
});

/** The resolved policy without `explain` (spec §3 resolve). */
export const v2PolicySchema = v.object({
	constraints: v.array(v2ConstraintSchema),
	coverage: v2CoverageSchema,
	duties: v2DutiesSchema,
	hash: v2HashSchema,
	notices: v.array(v2NoticeSchema),
	operations: v.array(v2OperationSchema),
	rights: v.array(v2RightSchema),
	signals: v.array(v2SignalBindingSchema),
});

export const v2ServiceInputSchema = v.object({
	id: v.string(),
	operations: v.array(v.string()),
	purpose: v2PurposeSchema,
	vendor: v.object({
		id: v.string(),
		legalName: v.optional(v.string()),
		name: v.string(),
		privacyPolicyUrl: v.optional(v.string()),
	}),
});

/**
 * The site's container for the place (project `presentation`), every field
 * set: the `container` the stock UI's layout resolver takes. Under contract
 * 2 it decides the layout; a host's `container` prop does not replace it.
 */
export const v2ContainerSchema = v.variant('type', [
	v.object({
		position: v.picklist(CONSENT_CARD_POSITIONS),
		type: v.literal('card'),
	}),
	v.object({
		edge: v.picklist(CONSENT_BANNER_EDGES),
		type: v.literal('banner'),
	}),
	v.object({
		side: v.picklist(CONSENT_DRAWER_SIDES),
		type: v.literal('drawer'),
	}),
]);

/** No presentation entry for the place: a Card in the `start` corner. */
export const V2_DEFAULT_CONTAINER: Readonly<V2Container> = Object.freeze({
	position: 'start',
	type: 'card',
});

export const v2EnvelopeInputsSchema = v.object({
	adapters: v.optional(
		v.array(
			v.object({
				kind: v.picklist(['google-consent-mode', 'iab-gpp', 'iab-tcf']),
				version: v.string(),
			})
		),
		[]
	),
	agentOptOutRequiresSignedPermission: v.optional(v.boolean(), false),
	legalLinks: v.optional(v.record(v.string(), v.string()), {}),
	presentation: v.optional(
		v.object({
			/**
			 * The site asks for a Close control on the first layer (project
			 * `presentation`), which the stock UI draws as a × in the
			 * container's corner. Off unless set.
			 */
			close: v.optional(v.boolean(), false),
			container: v.optional(v2ContainerSchema, () => ({
				...V2_DEFAULT_CONTAINER,
			})),
			edgeStyle: v.optional(v.picklist(CONSENT_EDGE_STYLES), 'inset'),
		}),
		() => ({
			close: false,
			container: { ...V2_DEFAULT_CONTAINER },
			edgeStyle: 'inset',
		})
	),
	reaskAfter: v.optional(v2PeriodSchema),
	services: v.optional(v.array(v2ServiceInputSchema), []),
});

/** `[slot, text, locked, lang]`. */
export const v2WordingSlotSchema = v.tuple([
	v.string(),
	v.string(),
	v.boolean(),
	v.string(),
]);

export const v2WordingSchema = v.object({
	default: v.string(),
	language: v.string(),
	offer: v.array(v.string()),
	placeholders: v.optional(v.record(v.string(), v.array(v.string())), {}),
	slots: v.array(v2WordingSlotSchema),
	templateSet: v2HashSchema,
});

export const v2ResolutionSchema = v.object({
	age: v.object({
		input: v2AgeInputSchema,
		source: v.picklist(['site', 'none', 'test']),
	}),
	at: v2InstantSchema,
	packs: v.array(v.string()),
	place: v.object({
		source: v.picklist(['cdn', 'test', 'none']),
		territory: v.nullable(v.string()),
	}),
	registration: v.picklist(['known', 'unknown', 'none']),
});

export const v2ArtifactSchema = v.object({
	config: v2HashSchema,
	digest: v2HashSchema,
	engine: v.string(),
	registration: v.nullable(v2HashSchema),
	release: v2HashSchema,
});

export const v2InitOutputSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	artifact: v2ArtifactSchema,
	context: v2ContextSchema,
	envelopeInputs: v2EnvelopeInputsSchema,
	policy: v2PolicySchema,
	resolution: v2ResolutionSchema,
	schema: v.literal(2),
	/** Carried over from contract 1 unchanged. */
	scriptRegistry: v.optional(v.unknown()),
	serverTime: v2InstantSchema,
	wording: v2WordingSchema,
});

export type V2Duties = v.InferOutput<typeof v2DutiesSchema>;
export type V2Operation = v.InferOutput<typeof v2OperationSchema>;
export type V2Constraint = v.InferOutput<typeof v2ConstraintSchema>;
export type V2Right = v.InferOutput<typeof v2RightSchema>;
export type V2Notice = v.InferOutput<typeof v2NoticeSchema>;
export type V2SignalBinding = v.InferOutput<typeof v2SignalBindingSchema>;
export type V2Policy = v.InferOutput<typeof v2PolicySchema>;
export type V2EnvelopeInputs = v.InferOutput<typeof v2EnvelopeInputsSchema>;
export type V2Container = v.InferOutput<typeof v2ContainerSchema>;
export type V2Wording = v.InferOutput<typeof v2WordingSchema>;
export type V2Resolution = v.InferOutput<typeof v2ResolutionSchema>;
export type V2InitOutput = v.InferOutput<typeof v2InitOutputSchema>;

/** `GET /v1/consent/init` query for contract 2 (api.md §3.1). */
export interface V2InitQuery {
	sem: typeof V2_SEMANTICS;
	/** Hex part of the build's `code-registration:` digest. */
	b?: string;
	/** `unknown`, `<atLeast>-<below>`, `<atLeast>-` or `-<below>`. */
	age?: string;
	lang?: string;
}

/** Whether an init body answers contract 2 (`schema: 2`). */
export const isV2InitBody = function isV2InitBody(input: unknown): boolean {
	return (
		typeof input === 'object' &&
		input !== null &&
		(input as { schema?: unknown }).schema === 2
	);
};

/**
 * Parses an init v2 body. Throws a valibot error naming the first issue
 * when the body does not match the contract.
 */
export const parseV2InitOutput = (input: unknown): V2InitOutput =>
	v.parse(v2InitOutputSchema, input);

/** Like {@link parseV2InitOutput}, without throwing. */
export const safeParseV2InitOutput = (input: unknown) =>
	v.safeParse(v2InitOutputSchema, input);
