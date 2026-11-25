/**
 * valibot schemas for the spec §2 inputs (Pack, Release, ProjectConfig,
 * Attestation, Tighten) and the §6 event and command shapes. Server, CLI
 * and build only; client subpaths trust data the wire parser already
 * checked. Objects are strict: an unknown field fails.
 */

import * as v from 'valibot';

import {
	AD_TARGETING,
	ONWARD,
	PROFILING,
	SENSITIVE_USE,
	VALUE_EXCHANGE,
} from './internal/domains';
import { compareInstants, isPeriod } from './period';
import type {
	Activity,
	Attestation,
	Pack,
	ProjectConfig,
	Release,
	Tighten,
} from './types';
import {
	ACTIVITIES,
	ACTORS,
	BANNER_EDGES,
	CARD_POSITIONS,
	DATA_CATEGORIES,
	DRAWER_SIDES,
	EDGE_STYLES,
	ID_PATTERN,
	PURPOSES,
	REQUIREMENTS,
} from './vocabulary';

// ---------------------------------------------------------------------------
// Primitives

/**
 * valibot's strict check is `key in entries`, so `constructor` would pass as
 * declared and be dropped; null-prototype entries keep it unknown.
 */
const strictObject = <const TEntries extends v.ObjectEntries>(
	entries: TEntries
) => v.strictObject(Object.assign(Object.create(null), entries) as TEntries);

const RESERVED_KEYS: ReadonlySet<string> = new Set([
	'__proto__',
	'constructor',
	'prototype',
]);

/** valibot's record takes an array as a map and silently drops reserved keys. */
const isPlainMap = (input: unknown): boolean =>
	typeof input === 'object' &&
	input !== null &&
	!Array.isArray(input) &&
	Object.keys(input).every((key) => !RESERVED_KEYS.has(key));

const record = <
	TKey extends Parameters<typeof v.record>[0],
	TValue extends v.GenericSchema,
>(
	key: TKey,
	value: TValue
) => {
	const schema = v.record(key, value);
	return v.pipe(
		v.custom<v.InferInput<typeof schema>>(
			isPlainMap,
			'Expected a map, without __proto__, constructor or prototype keys'
		),
		schema
	);
};

const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u;
const HASH_PATTERN = /^[a-z][a-z-]*:[^\s:]+$/u;

export const IdSchema = v.pipe(v.string(), v.minLength(1));
export const LocalIdSchema = v.pipe(v.string(), v.regex(ID_PATTERN));
export const HashSchema = v.pipe(v.string(), v.regex(HASH_PATTERN));
/** A notice version (`notice:…`, §10.4). */
const NoticeVersionSchema = v.pipe(
	HashSchema,
	v.startsWith('notice:', 'expected a notice: hash')
);
export const Bcp47Schema = v.pipe(
	v.string(),
	v.regex(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u)
);
/** UTC, RFC 3339, with `Z`. */
const isInstant = function isInstant(value: string): boolean {
	try {
		compareInstants(value, value);
		return true;
	} catch {
		return false;
	}
};
export const InstantSchema = v.pipe(
	v.string(),
	v.regex(INSTANT_PATTERN),
	v.check(isInstant, 'Not a UTC calendar instant')
);
export const PeriodSchema = v.pipe(
	v.string(),
	v.check(isPeriod, 'Invalid ISO 8601 period')
);
export const TerritorySchema = v.pipe(v.string(), v.minLength(1));
/** Half-open `[from, until)`; `until` after `from`, so it contains an instant. */
export const IntervalSchema = v.pipe(
	strictObject({
		from: InstantSchema,
		until: v.optional(InstantSchema),
	}),
	v.check(
		(i) =>
			i.until === undefined ||
			!isInstant(i.from) ||
			!isInstant(i.until) ||
			compareInstants(i.from, i.until) < 0,
		'An interval ends after it starts'
	)
);

export const PurposeSchema = v.picklist(PURPOSES);
export const ActivitySchema = v.picklist(ACTIVITIES);
export const RequirementSchema = v.picklist(REQUIREMENTS);
export const DataCategorySchema = v.picklist(DATA_CATEGORIES);
export const ActorSchema = v.picklist(ACTORS);

const wholeYears = v.pipe(v.number(), v.integer(), v.minValue(0));

/** Whole years, half-open; `below` ≥ 1; `atLeast` < `below`. */
export const AgeRangeSchema = v.pipe(
	strictObject({
		atLeast: v.optional(wholeYears),
		below: v.optional(v.pipe(wholeYears, v.minValue(1))),
	}),
	v.check(
		(r) =>
			r.atLeast === undefined || r.below === undefined || r.atLeast < r.below,
		'atLeast must be below below'
	)
);
export const AgeInputSchema = v.union([v.literal('unknown'), AgeRangeSchema]);

// ---------------------------------------------------------------------------
// Facts and clauses

const BOOL_FACTS = [
	'accessesDevice',
	'usesDataForOwnPurposes',
	'combinesAcrossCustomers',
	'crossSite',
	'individualTracking',
	'soleServiceImprovement',
	'appearanceOnly',
	'aggregateOnly',
	'anonymousOutputsOnly',
	'collectsEmittedInfo',
	'userInitiated',
	'infersCharacteristics',
	'recipientWillAcquireAsPersonalData',
] as const;
const bool = v.optional(v.boolean());

export const FactsSchema = strictObject({
	accessesDevice: bool,
	adTargeting: v.optional(v.picklist(AD_TARGETING)),
	aggregateOnly: bool,
	anonymousOutputsOnly: bool,
	appearanceOnly: bool,
	collectsEmittedInfo: bool,
	combinesAcrossCustomers: bool,
	crossSite: bool,
	dataCategories: v.optional(v.array(DataCategorySchema)),
	dataRetention: v.optional(PeriodSchema),
	individualTracking: bool,
	infersCharacteristics: bool,
	ipMaskBits: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
	onwardTransfer: v.optional(v.picklist(ONWARD)),
	profiling: v.optional(v.picklist(PROFILING)),
	recipientWillAcquireAsPersonalData: bool,
	sensitiveUsePurpose: v.optional(v.picklist(SENSITIVE_USE)),
	soleServiceImprovement: bool,
	trackerLifetime: v.optional(PeriodSchema),
	userInitiated: bool,
	usesDataForOwnPurposes: bool,
	valueExchange: v.optional(v.picklist(VALUE_EXCHANGE)),
});

const inClause = <F extends string, T extends readonly [string, ...string[]]>(
	fact: F,
	values: T
) => strictObject({ fact: v.literal(fact), in: v.array(v.picklist(values)) });

export const ClauseSchema = v.union([
	strictObject({ fact: v.literal('purpose'), in: v.array(PurposeSchema) }),
	strictObject({ fact: v.picklist(BOOL_FACTS), is: v.boolean() }),
	inClause('onwardTransfer', ONWARD),
	inClause('sensitiveUsePurpose', SENSITIVE_USE),
	inClause('valueExchange', VALUE_EXCHANGE),
	inClause('adTargeting', AD_TARGETING),
	inClause('profiling', PROFILING),
	strictObject({
		fact: v.literal('dataCategories'),
		intersects: v.array(DataCategorySchema),
	}),
	strictObject({ fact: v.literal('ipMaskBits'), gte: v.number() }),
	strictObject({
		atMost: PeriodSchema,
		fact: v.picklist(['trackerLifetime', 'dataRetention']),
	}),
]);
export const WhenSchema = v.array(ClauseSchema);

// ---------------------------------------------------------------------------
// Rows

export const DisplaySchema = record(
	Bcp47Schema,
	strictObject({ summary: v.string(), title: v.string() })
);

const row = {
	display: v.optional(DisplaySchema),
	effective: v.optional(IntervalSchema),
	id: IdSchema,
	sources: v.pipe(v.array(IdSchema), v.minLength(1)),
};

export const InterpretationSchema = strictObject({
	...row,
	activity: ActivitySchema,
	onUnknown: v.optional(v.picklist(['match', 'ignore'])),
	when: WhenSchema,
});
export const ExceptionSchema = strictObject({
	...row,
	grantBy: v.optional(ActorSchema),
	requirement: RequirementSchema,
	separate: v.optional(v.boolean()),
	when: WhenSchema,
});
export const RaiseSchema = strictObject({
	...row,
	ages: v.optional(
		v.pipe(
			AgeRangeSchema,
			v.check(
				(r) => r.atLeast !== undefined || r.below !== undefined,
				'A raise sets at least one age bound'
			)
		)
	),
	dataCategories: v.optional(v.array(DataCategorySchema)),
	grantBy: v.optional(ActorSchema),
	onUnknownAge: v.optional(v.picklist(['match', 'ignore'])),
	requirement: RequirementSchema,
	separate: v.optional(v.boolean()),
});
export const ActivityRuleSchema = strictObject({
	...row,
	default: RequirementSchema,
	exceptions: v.optional(v.array(ExceptionSchema)),
	grantBy: v.optional(ActorSchema),
	raises: v.optional(v.array(RaiseSchema)),
	separate: v.optional(v.boolean()),
});
export const RightSchema = strictObject({
	...row,
	activities: v.array(ActivitySchema),
	agentPermissionMayBeRequired: v.optional(v.boolean()),
	alternativeGroup: v.optional(IdSchema),
	icon: v.optional(v.literal('ca-privacy-options')),
	key: IdSchema,
	placement: v.array(
		v.picklist(['persistent-link', 'settings', 'first-layer'])
	),
	scope: v.picklist(['device', 'known-person', 'both']),
	titles: record(Bcp47Schema, v.string()),
	twoStepLift: v.optional(v.boolean()),
});

export const DutiesSchema = strictObject({
	agentsGrant: v.optional(v.picklist(['needs-person', 'allowed'])),
	consentMax: v.optional(PeriodSchema),
	equalProminence: v.optional(v.boolean()),
	firstLayerFloor: v.optional(v.picklist(['none', 'notice', 'choice'])),
	gpc: v.optional(
		v.array(
			strictObject({
				activity: ActivitySchema,
				handling: v.picklist(['ignored', 'honored', 'required']),
			})
		)
	),
	invalidateGrantsBefore: v.optional(
		strictObject(
			Object.fromEntries(
				PURPOSES.map((q) => [q, v.optional(InstantSchema)])
			) as Record<
				(typeof PURPOSES)[number],
				v.OptionalSchema<typeof InstantSchema, undefined>
			>
		)
	),
	languageDefault: v.optional(Bcp47Schema),
	languagesOffer: v.optional(v.array(Bcp47Schema)),
	noticeAtCollection: v.optional(v.boolean()),
	noticeRepeat: v.optional(PeriodSchema),
	objectionPlacement: v.optional(v.picklist(['settings', 'first-layer'])),
	onClose: v.optional(v.picklist(['nothing', 'refuse'])),
	onContinue: v.optional(v.picklist(['nothing', 'refuse'])),
	pageBlocking: v.optional(v.picklist(['forbidden', 'allowed'])),
	preselected: v.optional(v.picklist(['forbidden', 'allowed'])),
	recordFieldsForbidden: v.optional(
		v.array(v.picklist(['ipAddress', 'userAgent']))
	),
	recordRetentionMax: v.optional(PeriodSchema),
	recordRetentionMin: v.optional(PeriodSchema),
	refusalMin: v.optional(PeriodSchema),
	rejectOnFirstLayer: v.optional(v.boolean()),
	signalStatus: v.optional(v.boolean()),
	unknownAgeAs: v.optional(wholeYears),
	vendors: v.optional(v.picklist(['none', 'named', 'choice'])),
});
export const DutyRowSchema = strictObject({ ...row, value: DutiesSchema });

// ---------------------------------------------------------------------------
// Packs and releases

export const PackSchema = strictObject({
	activities: strictObject(
		Object.fromEntries(
			ACTIVITIES.map((a) => [a, v.optional(ActivityRuleSchema)])
		) as Record<
			Activity,
			v.OptionalSchema<typeof ActivityRuleSchema, undefined>
		>
	),
	appliesTo: v.array(TerritorySchema),
	authority: v.optional(v.string()),
	delegates: v.optional(v.array(IdSchema)),
	display: DisplaySchema,
	duties: v.array(DutyRowSchema),
	effective: IntervalSchema,
	id: IdSchema,
	implements: v.optional(
		strictObject({
			replaces: record(IdSchema, v.array(IdSchema)),
			template: IdSchema,
		})
	),
	includes: v.optional(v.array(IdSchema)),
	interpretations: v.array(InterpretationSchema),
	kind: v.picklist(['authority', 'template', 'fallback', 'unknown']),
	notCoverable: v.optional(v.boolean()),
	rights: v.array(RightSchema),
	schema: v.literal(2),
	sources: record(
		IdSchema,
		strictObject({
			edition: v.optional(HashSchema),
			force: v.picklist(['law', 'guidance', 'product', 'counsel']),
			locator: v.string(),
			uri: v.string(),
		})
	),
	terms: v.optional(record(Bcp47Schema, record(v.string(), v.string()))),
});

export const CoverageEntrySchema = strictObject({
	effective: IntervalSchema,
	packs: v.array(IdSchema),
	partial: v.optional(v.literal(true)),
});

export const ReleaseSchema = strictObject({
	ageBounds: v.array(wholeYears),
	catalogue: HashSchema,
	coverage: record(TerritorySchema, v.array(CoverageEntrySchema)),
	engine: v.string(),
	hash: HashSchema,
	id: v.string(),
	packs: v.array(strictObject({ hash: HashSchema, id: IdSchema })),
	publishedAt: InstantSchema,
	purposeDefaults: HashSchema,
	signature: v.string(),
	territories: HashSchema,
});

// ---------------------------------------------------------------------------
// Project configuration

export const OperationSchema = strictObject({
	alsoServes: v.optional(v.array(PurposeSchema)),
	facts: v.optional(FactsSchema),
	id: LocalIdSchema,
	purpose: PurposeSchema,
});
export const ServiceSchema = strictObject({
	alsoServes: v.optional(v.array(PurposeSchema)),
	catalogue: v.optional(IdSchema),
	facts: v.optional(FactsSchema),
	id: LocalIdSchema,
	operations: v.optional(v.array(OperationSchema)),
	options: v.optional(record(v.string(), v.unknown())),
	purpose: PurposeSchema,
	vendor: LocalIdSchema,
});
export const VendorSchema = strictObject({
	id: LocalIdSchema,
	legalName: v.string(),
	name: v.string(),
	privacyPolicyUrl: v.string(),
});

const approval = {
	approvedAt: InstantSchema,
	approvedBy: v.string(),
	by: v.string(),
	effective: IntervalSchema,
	note: v.string(),
};

/** `effective.from >= approvedAt` (§10.3); an invalid instant is reported on its own. */
const approvedBeforeEffective = <
	T extends { approvedAt: string; effective: { from: string } },
>(
	a: T
): boolean =>
	!isInstant(a.effective.from) ||
	!isInstant(a.approvedAt) ||
	compareInstants(a.effective.from, a.approvedAt) >= 0;

export const AttestationSchema = v.variant('kind', [
	v.pipe(
		strictObject({
			...approval,
			basis: v.optional(HashSchema),
			facts: v.optional(FactsSchema),
			kind: v.literal('facts'),
			operation: v.optional(LocalIdSchema),
			purpose: v.optional(PurposeSchema),
			service: v.union([v.literal('*'), LocalIdSchema]),
		}),
		v.check(
			(a) => a.facts !== undefined || a.purpose !== undefined,
			'An attestation sets facts or purpose'
		),
		v.check(approvedBeforeEffective, 'effective.from precedes approvedAt')
	),
	v.pipe(
		strictObject({
			...approval,
			kind: v.literal('not-covered'),
			pack: IdSchema,
		}),
		v.check(approvedBeforeEffective, 'effective.from precedes approvedAt')
	),
]);

const where = v.array(v.union([v.literal('world'), TerritorySchema]));

/** The stock UI's container, every field set (`Container`). */
export const ContainerSchema = v.variant('type', [
	strictObject({
		position: v.picklist(CARD_POSITIONS),
		type: v.literal('card'),
	}),
	strictObject({ edge: v.picklist(BANNER_EDGES), type: v.literal('banner') }),
	strictObject({ side: v.picklist(DRAWER_SIDES), type: v.literal('drawer') }),
]);

export const TightenSchema = strictObject({
	activity: v.optional(ActivitySchema),
	disableExceptions: v.optional(v.array(IdSchema)),
	duties: v.optional(DutiesSchema),
	operation: v.optional(IdSchema),
	purpose: v.optional(PurposeSchema),
	requirement: v.optional(RequirementSchema),
	where,
});

export const AdapterConfigSchema = strictObject({
	kind: v.picklist(['google-consent-mode', 'iab-gpp', 'iab-tcf']),
	options: v.optional(record(v.string(), v.unknown())),
	version: v.string(),
});

export const ProjectConfigSchema = strictObject({
	adapters: v.optional(v.array(AdapterConfigSchema)),
	agentOptOutRequiresSignedPermission: v.optional(
		strictObject({ approvedAt: InstantSchema, approvedBy: v.string() })
	),
	attestations: v.array(AttestationSchema),
	// `unknownLocation` only with 'none' (§10.9).
	fallback: v.optional(
		v.variant('mode', [
			strictObject({
				approvedAt: InstantSchema,
				approvedBy: v.string(),
				mode: v.literal('notice-only'),
			}),
			strictObject({
				approvedAt: InstantSchema,
				approvedBy: v.string(),
				mode: v.literal('none'),
				unknownLocation: v.optional(v.picklist(['same', 'withhold'])),
			}),
		])
	),
	holds: v.optional(
		v.array(strictObject({ path: v.string(), release: HashSchema }))
	),
	presentation: v.optional(
		v.array(
			strictObject({
				close: v.optional(v.boolean()),
				container: ContainerSchema,
				edgeStyle: v.optional(v.picklist(EDGE_STYLES)),
				where: v.optional(where),
			})
		)
	),
	reaskAfter: v.optional(PeriodSchema),
	release: v.union([
		strictObject({ channel: v.picklist(['stable', 'preview']) }),
		strictObject({ pin: HashSchema }),
	]),
	schema: v.literal(2),
	services: v.array(ServiceSchema),
	tighten: v.array(TightenSchema),
	vendors: v.optional(v.array(VendorSchema)),
	wording: v.optional(record(Bcp47Schema, record(v.string(), v.string()))),
});

// ---------------------------------------------------------------------------
// Events and commands (§6; api.md §4.1)

export const ScopeSchema = v.picklist(['device', 'known-person']);
export const ActionSchema = v.picklist([
	'grant',
	'refuse',
	'withdraw',
	'object',
	'opt-out',
	'limit',
	'lift',
	'acknowledge',
	'dismiss',
	'signal',
	'respond',
]);
export const ActorTypeSchema = v.picklist([
	'subject',
	'guardian',
	'agent',
	'business',
	'operator',
	'system',
]);
export const AuthorizationSchema = strictObject({
	kind: v.picklist(['signed-permission', 'guardian', 'account']),
	ref: v.string(),
});

/** `purpose:<p>` | `operation:<key>` | `right:<id>` | `notice:<scope>` | `prompt` | `request:<id>`. */
export const CommandTargetSchema = v.pipe(
	v.string(),
	v.regex(
		/^(?:purpose:(?:necessary|functionality|experience|measurement|marketing)|operation:\S+|right:\S+|notice:(?:device|known-person)|prompt|request:\S+)$/u
	)
);

export const RevisionSchema = v.pipe(v.string(), v.minLength(1));

export const DecisionsSchema = v.array(
	strictObject({
		activity: v.optional(ActivitySchema),
		constraintSources: v.array(IdSchema),
		operation: v.string(),
		purpose: PurposeSchema,
		value: v.boolean(),
	})
);

const AdapterRecordSchema = strictObject({
	kind: v.string(),
	nativeInput: v.nullable(HashSchema),
	output: HashSchema,
	version: v.string(),
});

const eventBase = {
	action: ActionSchema,
	actorType: ActorTypeSchema,
	adapters: v.optional(v.array(AdapterRecordSchema)),
	age: AgeInputSchema,
	artifact: v.nullable(HashSchema),
	authorization: v.optional(AuthorizationSchema),
	config: v.nullable(HashSchema),
	confirmedBy: v.optional(v.picklist(['subject', 'guardian'])),
	effective: v.boolean(),
	expectedRevision: RevisionSchema,
	id: v.string(),
	idempotencyKey: v.string(),
	observedSignals: v.optional(v.array(v.literal('gpc'))),
	occurredAt: InstantSchema,
	payloadDigest: HashSchema,
	place: v.nullable(TerritorySchema),
	policy: v.nullable(HashSchema),
	preparedBy: v.optional(v.literal('agent')),
	projectId: v.string(),
	property: v.nullable(v.string()),
	recordedAt: InstantSchema,
	release: v.nullable(HashSchema),
	requestId: v.string(),
	resultingRevision: RevisionSchema,
	scope: ScopeSchema,
	sdk: v.nullable(v.string()),
	seq: v.pipe(v.number(), v.integer(), v.minValue(0)),
	subjectId: v.string(),
	target: CommandTargetSchema,
	test: v.optional(v.literal(true)),
	verification: v.picklist(['verified', 'mismatch', 'legacy', 'unverifiable']),
	verificationReason: v.optional(v.string()),
};

const interactive = {
	...eventBase,
	control: v.string(),
	decisions: DecisionsSchema,
	envelope: HashSchema,
	language: Bcp47Schema,
	source: v.picklist(['banner', 'dialog', 'widget', 'custom-ui', 'agent-tool']),
	viewRevision: RevisionSchema,
	wording: v.nullable(HashSchema),
};

const bindings = v.array(
	strictObject({ activity: ActivitySchema, right: IdSchema })
);

/** Spec §6 `ConsentEvent`. */
export const ConsentEventSchema = v.union([
	strictObject({
		...interactive,
		kind: v.picklist(['consent.saved', 'prompt.dismissed']),
	}),
	// Names the notice version acknowledged, so the server counts its delivery (§10.4).
	strictObject({
		...interactive,
		kind: v.literal('notice.acknowledged'),
		notice: NoticeVersionSchema,
	}),
	strictObject({
		...interactive,
		kind: v.picklist(['opt_out.recorded', 'opt_out.lifted']),
		right: IdSchema,
		step: v.optional(v.picklist([1, 2])),
	}),
	strictObject({
		...eventBase,
		bindings,
		kind: v.literal('signal.applied'),
		signal: v.literal('gpc'),
		source: v.literal('signal'),
	}),
	strictObject({
		...eventBase,
		decisions: DecisionsSchema,
		kind: v.literal('consent.saved'),
		source: v.picklist(['api', 'migration']),
	}),
	strictObject({
		...eventBase,
		kind: v.picklist(['opt_out.recorded', 'opt_out.lifted']),
		right: IdSchema,
		source: v.picklist(['api', 'migration']),
	}),
	v.pipe(
		strictObject({
			...eventBase,
			action: v.literal('respond'),
			kind: v.literal('request.responded'),
			response: strictObject({
				reason: v.optional(v.string()),
				status: v.picklist(['honored', 'partly-honored', 'denied']),
			}),
			source: v.literal('api'),
		}),
		v.check(
			(e) => e.response.status === 'honored' || e.response.reason !== undefined,
			'reason is required unless honored'
		)
	),
]);

/** The wording block an interactive command carries (api.md §4.1). */
export const CommandWordingSchema = strictObject({
	codeLabels: v.array(
		strictObject({
			nfc: v.optional(v.literal(false)),
			slot: v.string(),
			source: v.literal('code'),
			text: v.nullable(v.string()),
		})
	),
	language: Bcp47Schema,
	slots: v.array(v.string()),
	templateSet: HashSchema,
	variables: record(
		v.string(),
		v.variant('kind', [
			strictObject({ kind: v.literal('text'), value: v.string() }),
			strictObject({
				kind: v.literal('count'),
				plural: v.picklist(['zero', 'one', 'two', 'few', 'many', 'other']),
				value: v.number(),
			}),
			strictObject({
				formatted: v.string(),
				kind: v.literal('date'),
				value: InstantSchema,
			}),
		])
	),
});

/**
 * One command as the client sends it (api.md §4.1). A `notice.acknowledged`
 * command, and only it, names the notice version it acknowledges (§5).
 */
export const CommandSchema = v.pipe(
	strictObject({
		action: ActionSchema,
		actor: strictObject({
			authorization: v.optional(AuthorizationSchema),
			confirmedBy: v.optional(v.picklist(['subject', 'guardian'])),
			preparedBy: v.optional(v.literal('agent')),
			type: ActorTypeSchema,
		}),
		adapters: v.optional(v.array(AdapterRecordSchema)),
		bindings: v.optional(bindings),
		control: v.optional(v.string()),
		decisions: v.optional(DecisionsSchema),
		envelope: v.optional(HashSchema),
		expectedRevision: RevisionSchema,
		idempotencyKey: v.string(),
		kind: v.picklist([
			'consent.saved',
			'notice.acknowledged',
			'prompt.dismissed',
			'opt_out.recorded',
			'opt_out.lifted',
			'signal.applied',
		]),
		notice: v.optional(NoticeVersionSchema),
		occurredAt: InstantSchema,
		requestId: v.string(),
		right: v.optional(IdSchema),
		scope: ScopeSchema,
		signal: v.optional(v.literal('gpc')),
		source: v.optional(
			v.picklist([
				'banner',
				'dialog',
				'widget',
				'custom-ui',
				'agent-tool',
				'api',
				'migration',
				'signal',
			])
		),
		step: v.optional(v.picklist([1, 2])),
		target: CommandTargetSchema,
		viewRevision: v.optional(RevisionSchema),
		wording: v.optional(CommandWordingSchema),
	}),
	v.check(
		(command) =>
			(command.kind === 'notice.acknowledged') ===
			(command.notice !== undefined),
		'notice.acknowledged names its notice version; no other command does'
	)
);

/** The `POST /v1/consent/commands` body (§10.14). */
export const CommandBatchSchema = strictObject({
	commands: v.array(CommandSchema),
	contextToken: v.nullable(v.string()),
	envelopeBody: v.optional(v.unknown()),
	identityToken: v.optional(v.string()),
	observedSignals: v.array(v.literal('gpc')),
	property: v.nullable(v.string()),
	sdk: v.string(),
	subjectId: v.string(),
});

// ---------------------------------------------------------------------------
// Parse helpers

export type ConsentEvent = v.InferOutput<typeof ConsentEventSchema>;
export type WireCommand = v.InferOutput<typeof CommandSchema>;
export type CommandBatch = v.InferOutput<typeof CommandBatchSchema>;

export const parsePack = (input: unknown): Pack => v.parse(PackSchema, input);
export const parseRelease = (input: unknown): Release =>
	v.parse(ReleaseSchema, input);
export const parseProjectConfig = (input: unknown): ProjectConfig =>
	v.parse(ProjectConfigSchema, input);
export const parseAttestation = (input: unknown): Attestation =>
	v.parse(AttestationSchema, input);
export const parseTighten = (input: unknown): Tighten =>
	v.parse(TightenSchema, input);
