/**
 * `GET /v1/consent/init` response for schema 3. Subject-free and
 * CDN-cacheable: carries the resolved policy for the place, age and
 * registration, the envelope inputs, wording, `ageBounds` and `serverTime`,
 * with no context token.
 */

import type { HexColor } from '@inth/policies/types';
import {
	APPEARANCE_RADIUS_MAX,
	APPEARANCE_RADIUS_MIN,
	BUTTON_EMPHASES,
	BUTTON_STYLES,
	FOOTER_STYLES,
	HEX_COLOR_PATTERN,
} from '@inth/policies/vocabulary';
import * as v from 'valibot';

import { brandingSchema } from '../../shared/branding.model';
import {
	CONSENT_BANNER_EDGES,
	CONSENT_CARD_POSITIONS,
	CONSENT_DRAWER_SIDES,
	CONSENT_EDGE_STYLES,
} from '../../shared/policy/policy-surface';
import {
	v3ActivitySchema,
	v3ActorSchema,
	v3AdapterKindSchema,
	v3AgeInputSchema,
	v3HashSchema,
	v3InstantSchema,
	v3OptionalPurposeSchema,
	v3PeriodSchema,
	v3PurposeSchema,
	v3RequirementSchema,
} from './common.model';

const periods = v.optional(v.array(v3PeriodSchema));

/** `ResolvedSettings`: period settings are lists. */
export const v3SettingsSchema = v.object({
	agentsGrant: v.optional(v.picklist(['needs-person', 'allowed'])),
	consentMax: periods,
	equalProminence: v.optional(v.boolean()),
	firstLayerFloor: v.optional(v.picklist(['none', 'notice', 'choice'])),
	gpc: v.optional(
		v.array(
			v.object({
				activity: v3ActivitySchema,
				handling: v.picklist(['ignored', 'honored', 'required']),
			})
		)
	),
	invalidateGrantsBefore: v.optional(
		v.record(v3PurposeSchema, v3InstantSchema)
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
	recordLanguage: v.optional(v.picklist(['required', 'optional'])),
	recordRetentionMax: periods,
	recordRetentionMin: periods,
	refusalMin: periods,
	rejectOnFirstLayer: v.optional(v.boolean()),
	signalStatus: v.optional(v.boolean()),
	unknownAgeAs: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	vendors: v.optional(v.picklist(['none', 'named', 'choice'])),
});

export const v3OperationSchema = v.object({
	alsoServes: v.optional(v.array(v3PurposeSchema)),
	id: v.pipe(v.string(), v.minLength(1)),
	purpose: v3PurposeSchema,
	/** Semantics flags; a client lacking one keeps the operation off. */
	requires: v.optional(v.array(v.string())),
	service: v.optional(v.nullable(v.string())),
	synthetic: v.boolean(),
	vendor: v.optional(v.nullable(v.string())),
});

export const v3ConstraintSchema = v.object({
	activity: v3ActivitySchema,
	grantBy: v3ActorSchema,
	operation: v.string(),
	pack: v.string(),
	purpose: v3PurposeSchema,
	requirement: v3RequirementSchema,
	separate: v.boolean(),
	sources: v.array(v.string()),
});

export const v3RightSchema = v.object({
	activities: v.array(v3ActivitySchema),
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
			activity: v3ActivitySchema,
			operation: v.string(),
			purpose: v3PurposeSchema,
		})
	),
	titles: v.record(v.string(), v.string()),
	twoStepOptBackIn: v.optional(v.boolean()),
});

export const v3NoticeSchema = v.object({
	id: v.string(),
	operations: v.array(v.string()),
	placement: v.picklist(['first-layer', 'persistent-link']),
	scope: v.picklist(['device', 'known-person']),
	version: v3HashSchema,
});

export const v3SignalBindingSchema = v.object({
	activity: v3ActivitySchema,
	handling: v.picklist(['honored', 'required']),
	right: v.string(),
	signal: v.literal('gpc'),
});

export const v3CoverageSchema = v.object({
	entry: v.optional(
		v.object({ from: v3InstantSchema, until: v.optional(v3InstantSchema) })
	),
	status: v.picklist(['active', 'expired', 'fallback', 'unknown']),
	territory: v.nullable(v.string()),
});

/**
 * The site's container for the place (project `presentation`), every field
 * set: the `container` the stock UI's layout resolver takes.
 */
export const v3ContainerSchema = v.variant('type', [
	v.object({
		position: v.picklist(CONSENT_CARD_POSITIONS),
		type: v.literal('card'),
	}),
	v.object({
		edge: v.picklist(CONSENT_BANNER_EDGES),
		type: v.literal('banner'),
	}),
	v.object({
		edge: v.picklist(CONSENT_BANNER_EDGES),
		type: v.literal('pill'),
	}),
	v.object({
		side: v.picklist(CONSENT_DRAWER_SIDES),
		type: v.literal('drawer'),
	}),
]);

/** No presentation entry for the place: a Card in the `start` corner. */
export const V3_DEFAULT_CONTAINER: Readonly<V3Container> = Object.freeze({
	position: 'start',
	type: 'card',
});

/** Lowercase `#rrggbb` hex colour on the wire. */
export const v3HexColorSchema = v.pipe(
	v.string(),
	v.regex(HEX_COLOR_PATTERN)
) as v.GenericSchema<string, HexColor>;

/** Complete five-token colour palette for one colour scheme. */
export const v3PaletteSchema = v.object({
	border: v3HexColorSchema,
	button: v3HexColorSchema,
	surface: v3HexColorSchema,
	text: v3HexColorSchema,
	textMuted: v3HexColorSchema,
});

const v3AppearanceRadiusSchema = v.pipe(
	v.number(),
	v.integer(),
	v.check((n) => n >= APPEARANCE_RADIUS_MIN && n <= APPEARANCE_RADIUS_MAX)
);

/** Fallback visual tokens resolved onto a policy (covered by `policy.hash`). */
export const v3AppearanceSchema = v.object({
	buttonRadius: v.optional(v3AppearanceRadiusSchema),
	buttonStyle: v.optional(v.picklist(BUTTON_STYLES)),
	dark: v.optional(v3PaletteSchema),
	emphasis: v.optional(v.picklist(BUTTON_EMPHASES)),
	footer: v.optional(v.picklist(FOOTER_STYLES)),
	footerIcon: v.optional(v.picklist(['ca-privacy-options', 'choicemark'])),
	light: v.optional(v3PaletteSchema),
	radius: v.optional(v3AppearanceRadiusSchema),
});

/** Per-place layout resolved onto the policy (covered by `policy.hash`). */
export const v3PresentationSchema = v.object({
	appearance: v.optional(v3AppearanceSchema),
	block: v.optional(v.boolean(), false),
	close: v.boolean(),
	container: v3ContainerSchema,
	edgeStyle: v.picklist(CONSENT_EDGE_STYLES),
	preselected: v.optional(
		v.pipe(
			v.array(v3OptionalPurposeSchema),
			v.check(
				(list) => new Set(list).size === list.length,
				'preselected must not contain duplicates'
			)
		),
		() => []
	),
});

const v3PlainRecordSchema = v.pipe(
	v.custom<Record<string, unknown>>(
		(input) =>
			typeof input === 'object' && input !== null && !Array.isArray(input),
		'Expected an options object'
	),
	v.record(v.string(), v.unknown())
);

/** One adapter entry resolved for a territory, with optional checked options. */
export const v3AdapterSchema = v.object({
	kind: v3AdapterKindSchema,
	options: v.optional(v3PlainRecordSchema),
	version: v.string(),
});

/** The resolved policy without `explain`. */
export const v3PolicySchema = v.object({
	adapters: v.optional(v.array(v3AdapterSchema), () => []),
	constraints: v.array(v3ConstraintSchema),
	coverage: v3CoverageSchema,
	hash: v3HashSchema,
	notices: v.array(v3NoticeSchema),
	operations: v.array(v3OperationSchema),
	presentation: v3PresentationSchema,
	rights: v.array(v3RightSchema),
	settings: v3SettingsSchema,
	signals: v.array(v3SignalBindingSchema),
	/** Template set hash for this policy's wording (`template-set:…`); falls back to `manifest.wording.templateSet` / `init.wording.templateSet` when absent. */
	templateSet: v.optional(v3HashSchema),
});

export const v3ServiceInputSchema = v.object({
	id: v.string(),
	operations: v.array(v.string()),
	purpose: v3PurposeSchema,
	vendor: v.object({
		id: v.string(),
		legalName: v.optional(v.string()),
		name: v.string(),
		privacyPolicyUrl: v.optional(v.string()),
	}),
});

export const v3EnvelopeInputsSchema = v.object({
	adapters: v.optional(v.array(v3AdapterSchema), () => []),
	agentOptOutRequiresSignedPermission: v.optional(v.boolean(), false),
	legalLinks: v.optional(v.record(v.string(), v.string()), {}),
	reaskAfter: v.optional(v3PeriodSchema),
	services: v.optional(v.array(v3ServiceInputSchema), []),
});

/** `[slot, text, locked, lang]`. */
export const v3WordingSlotSchema = v.tuple([
	v.string(),
	v.string(),
	v.boolean(),
	v.string(),
]);

export const v3WordingSchema = v.object({
	default: v.string(),
	language: v.string(),
	offer: v.array(v.string()),
	placeholders: v.optional(v.record(v.string(), v.array(v.string())), {}),
	slots: v.array(v3WordingSlotSchema),
	templateSet: v3HashSchema,
});

export const v3ResolutionSchema = v.object({
	age: v.object({
		input: v3AgeInputSchema,
		source: v.picklist(['site', 'none', 'test']),
	}),
	at: v3InstantSchema,
	packs: v.array(v.string()),
	place: v.object({
		source: v.picklist(['cdn', 'test', 'none']),
		territory: v.nullable(v.string()),
	}),
	registration: v.picklist(['known', 'unknown', 'none']),
});

export const v3ArtifactSchema = v.object({
	config: v3HashSchema,
	digest: v3HashSchema,
	engine: v.string(),
	registration: v.nullable(v3HashSchema),
	release: v3HashSchema,
});

export const v3InitOutputSchema = v.object({
	ageBounds: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
	artifact: v3ArtifactSchema,
	branding: v.optional(brandingSchema),
	envelopeInputs: v3EnvelopeInputsSchema,
	policy: v3PolicySchema,
	resolution: v3ResolutionSchema,
	schema: v.literal(3),
	scriptRegistry: v.optional(v.unknown()),
	serverTime: v3InstantSchema,
	unclaimed: v.optional(v.object({ expiresAt: v.string() })),
	validUntil: v.optional(v.nullable(v3InstantSchema)),
	wording: v3WordingSchema,
});

export type V3Adapter = v.InferOutput<typeof v3AdapterSchema>;
export type V3Appearance = v.InferOutput<typeof v3AppearanceSchema>;
export type V3Palette = v.InferOutput<typeof v3PaletteSchema>;
export type V3Settings = v.InferOutput<typeof v3SettingsSchema>;
export type V3Operation = v.InferOutput<typeof v3OperationSchema>;
export type V3Constraint = v.InferOutput<typeof v3ConstraintSchema>;
export type V3Right = v.InferOutput<typeof v3RightSchema>;
export type V3Notice = v.InferOutput<typeof v3NoticeSchema>;
export type V3SignalBinding = v.InferOutput<typeof v3SignalBindingSchema>;
export type V3Policy = v.InferOutput<typeof v3PolicySchema>;
export type V3Presentation = v.InferOutput<typeof v3PresentationSchema>;
export type V3EnvelopeInputs = v.InferOutput<typeof v3EnvelopeInputsSchema>;
export type V3Container = v.InferOutput<typeof v3ContainerSchema>;
export type V3Wording = v.InferOutput<typeof v3WordingSchema>;
export type V3Resolution = v.InferOutput<typeof v3ResolutionSchema>;
export type V3InitOutput = v.InferOutput<typeof v3InitOutputSchema>;

/** `GET /v1/consent/init` query for schema 3. */
export interface V3InitQuery {
	/** Hex part of the build's `code-registration:` digest. */
	b?: string;
	/** `unknown`, `<atLeast>-<below>`, `<atLeast>-` or `-<below>`. */
	age?: string;
	lang?: string;
}

/** Whether an init body answers schema 3 (`schema: 3`). */
export const isV3InitBody = function isV3InitBody(input: unknown): boolean {
	return (
		typeof input === 'object' &&
		input !== null &&
		(input as { schema?: unknown }).schema === 3
	);
};

/**
 * Parses an init v3 body. Throws a valibot error naming the first issue
 * when the body does not match schema 3.
 */
export const parseV3InitOutput = (input: unknown): V3InitOutput =>
	v.parse(v3InitOutputSchema, input);

/** Like {@link parseV3InitOutput}, without throwing. */
export const safeParseV3InitOutput = (input: unknown) =>
	v.safeParse(v3InitOutputSchema, input);
