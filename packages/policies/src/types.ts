/**
 * Policies types, transcribed from the normative engine spec
 * (`final-shape.md` §2, revision 9). Keep this file in step with the spec:
 * a change here is a spec change. Types the spec leaves to the
 * implementation (resolved output) follow at the end.
 */

/** Row ids are qualified: `${packId}:${rowId}`. */
export type Id = string;
/**
 * `${artifactType}:${sha256}` over RFC 8785 JSON with NFC strings. The
 * preimage excludes its own digest and signature; unordered sets are sorted
 * by full canonical element; semantic order (wording, steps) is preserved.
 */
export type Hash = string;
export type Bcp47 = string;
/** UTC, RFC 3339. */
export type Instant = string;
/** ISO 8601 calendar period. */
export type Period = string;
/** From the release territory table; never 'world' as a coverage key. */
export type Territory = string;
/** Half-open `[from, until)`. */
export interface Interval {
	from: Instant;
	until?: Instant;
}

export type Purpose =
	| 'necessary'
	| 'functionality'
	| 'experience'
	| 'analytics'
	| 'marketing';
export type OptionalPurpose = Exclude<Purpose, 'necessary'>;
export type Activity =
	| 'device-access'
	| 'processing'
	| 'sale'
	| 'share'
	| 'targeted-ads'
	| 'profiling'
	| 'sensitive-use';
export type Requirement =
	| 'exempt'
	| 'notice'
	| 'can-object'
	| 'opt-out'
	| 'consent'
	| 'prohibited';
export type DataCategory =
	| 'standard'
	| 'sensitive'
	| 'health'
	| 'precise-location'
	| 'biometric';
/** D16: who may meet a consent constraint. */
export type Actor = 'person' | 'guardian' | 'self';
/**
 * Whole-year integers ≥ 0, half-open; `below` ≥ 1; `atLeast` < `below`.
 * A raise's `ages` sets at least one bound.
 */
export interface AgeRange {
	atLeast?: number;
	below?: number;
}
/** D24. */
export type AgeInput = 'unknown' | AgeRange;

export interface Facts {
	accessesDevice?: boolean;
	usesDataForOwnPurposes?: boolean;
	combinesAcrossCustomers?: boolean;
	crossSite?: boolean;
	individualTracking?: boolean;
	soleServiceImprovement?: boolean;
	onwardTransfer?: 'none' | 'improvement-providers' | 'other';
	appearanceOnly?: boolean;
	aggregateOnly?: boolean;
	anonymousOutputsOnly?: boolean;
	/**
	 * Collects or monitors information the device emits automatically
	 * (headers, device characteristics), not only stored information.
	 */
	collectsEmittedInfo?: boolean;
	/** Starts only on the person's explicit request (click-to-load). */
	userInitiated?: boolean;
	/** Uses the data to infer characteristics about the person. */
	infersCharacteristics?: boolean;
	/** One value: 'other' when any use falls outside the others. */
	sensitiveUsePurpose?:
		| 'requested-goods-or-services'
		| 'security-and-integrity'
		| 'short-term-transient'
		| 'nonpersonalized-advertising'
		| 'physical-safety'
		| 'service-quality-or-safety'
		| 'other';
	/** A recipient is expected to acquire the data as personal data. */
	recipientWillAcquireAsPersonalData?: boolean;
	ipMaskBits?: number;
	valueExchange?: 'none' | 'monetary' | 'other';
	adTargeting?: 'none' | 'contextual' | 'cross-context';
	profiling?: 'none' | 'ordinary' | 'high-risk' | 'legal-or-similar-effect';
	dataCategories?: readonly DataCategory[];
	/** Longest time from first storage to expiry, counting automatic renewals. */
	trackerLifetime?: Period;
	dataRetention?: Period;
}

export type BoolFact =
	| 'accessesDevice'
	| 'usesDataForOwnPurposes'
	| 'combinesAcrossCustomers'
	| 'crossSite'
	| 'individualTracking'
	| 'soleServiceImprovement'
	| 'appearanceOnly'
	| 'aggregateOnly'
	| 'anonymousOutputsOnly'
	| 'collectsEmittedInfo'
	| 'userInitiated'
	| 'infersCharacteristics'
	| 'recipientWillAcquireAsPersonalData';
/** `atMost` holds iff `t + fact <= t + atMost` for every `t`. */
export type Clause =
	| { fact: 'purpose'; in: readonly Purpose[] }
	| { fact: BoolFact; is: boolean }
	| {
			fact: 'onwardTransfer';
			in: readonly NonNullable<Facts['onwardTransfer']>[];
	  }
	| {
			fact: 'sensitiveUsePurpose';
			in: readonly NonNullable<Facts['sensitiveUsePurpose']>[];
	  }
	| {
			fact: 'valueExchange';
			in: readonly NonNullable<Facts['valueExchange']>[];
	  }
	| { fact: 'adTargeting'; in: readonly NonNullable<Facts['adTargeting']>[] }
	| { fact: 'profiling'; in: readonly NonNullable<Facts['profiling']>[] }
	| { fact: 'dataCategories'; intersects: readonly DataCategory[] }
	| { fact: 'ipMaskBits'; gte: number }
	| { fact: 'trackerLifetime' | 'dataRetention'; atMost: Period };
/** A conjunction of clauses. */
export type When = readonly Clause[];

/** Reviewed with the pack. */
export type Display = Readonly<
	Record<Bcp47, { title: string; summary: string }>
>;
/** `sources` is non-empty. */
export interface Row {
	id: Id;
	sources: readonly Id[];
	effective?: Interval;
	display?: Display;
}

export interface Interpretation extends Row {
	when: When;
	activity: Activity;
	onUnknown?: 'match' | 'ignore';
}
export interface Exception extends Row {
	when: When;
	requirement: Requirement;
	grantBy?: Actor;
	separate?: boolean;
}
/** Every specified selector must hold. */
export interface Raise extends Row {
	/** D24. */
	ages?: AgeRange;
	/** Default 'ignore'. */
	onUnknownAge?: 'match' | 'ignore';
	/** An unknown `dataCategories` satisfies this selector. */
	dataCategories?: readonly DataCategory[];
	requirement: Requirement;
	grantBy?: Actor;
	/** D23. */
	separate?: boolean;
}
export interface ActivityRule extends Row {
	default: Requirement;
	/** Default 'person'. */
	grantBy?: Actor;
	separate?: boolean;
	exceptions?: readonly Exception[];
	raises?: readonly Raise[];
}

export interface Right extends Row {
	key: Id;
	activities: readonly Activity[];
	/** Locked. */
	titles: Readonly<Record<Bcp47, string>>;
	icon?: 'ca-privacy-options';
	/** Presentation only (envelope); each right stays separate. */
	alternativeGroup?: Id;
	placement: readonly ('persistent-link' | 'settings' | 'first-layer')[];
	scope: 'device' | 'known-person' | 'both';
	/** CA §7028. */
	twoStepOptBackIn?: boolean;
	/** CA §7026(j); D17. */
	agentPermissionMayBeRequired?: boolean;
}

/** Omitted = no restriction; explicit null = build error. */
export interface PolicySettings {
	firstLayerFloor?: 'none' | 'notice' | 'choice';
	rejectOnFirstLayer?: boolean;
	equalProminence?: boolean;
	preselected?: 'forbidden' | 'allowed';
	pageBlocking?: 'forbidden' | 'allowed';
	onClose?: 'nothing' | 'refuse';
	onContinue?: 'nothing' | 'refuse';
	objectionPlacement?: 'settings' | 'first-layer';
	noticeAtCollection?: boolean;
	vendors?: 'none' | 'named' | 'choice';
	languagesOffer?: readonly Bcp47[];
	languageDefault?: Bcp47;
	consentMax?: Period;
	refusalMin?: Period;
	/** Absent = first use only. */
	noticeRepeat?: Period;
	recordRetentionMin?: Period;
	recordRetentionMax?: Period;
	recordFieldsForbidden?: readonly ('ipAddress' | 'userAgent')[];
	recordLanguage?: 'required' | 'optional';
	gpc?: readonly {
		activity: Activity;
		handling: 'ignored' | 'honored' | 'required';
	}[];
	signalStatus?: boolean;
	agentsGrant?: 'needs-person' | 'allowed';
	/** Whole years. */
	unknownAgeAs?: number;
	invalidateGrantsBefore?: Partial<Record<Purpose, Instant>>;
}
export interface SettingRow extends Row {
	value: PolicySettings;
}
export type DeadlineSetting =
	| 'consentMax'
	| 'refusalMin'
	| 'noticeRepeat'
	| 'recordRetentionMin'
	| 'recordRetentionMax';
/** Resolve output (§4): every contributing period kept. */
export interface ResolvedSettings extends Omit<
	PolicySettings,
	DeadlineSetting
> {
	consentMax?: readonly Period[];
	refusalMin?: readonly Period[];
	noticeRepeat?: readonly Period[];
	recordRetentionMin?: readonly Period[];
	recordRetentionMax?: readonly Period[];
}

export interface PackSource {
	uri: string;
	locator: string;
	edition?: Hash;
	force: 'law' | 'guidance' | 'product' | 'counsel';
}

export interface Pack {
	schema: 2;
	id: Id;
	kind: 'authority' | 'template' | 'fallback' | 'unknown';
	authority?: string;
	display: Display;
	appliesTo: readonly Territory[];
	effective: Interval;
	/** Has business applicability thresholds. */
	notCoverable?: boolean;
	includes?: readonly Id[];
	implements?: { template: Id; replaces: Readonly<Record<Id, readonly Id[]>> };
	delegates?: readonly Id[];
	interpretations: readonly Interpretation[];
	activities: Partial<Record<Activity, ActivityRule>>;
	rights: readonly Right[];
	settings: readonly SettingRow[];
	terms?: Readonly<Record<Bcp47, Readonly<Record<string, string>>>>;
	sources: Readonly<Record<Id, PackSource>>;
}

/**
 * `packs: []` = covered, no settings. `partial`: sub-territory rules unknown,
 * so fallback joins (a country without its state). `projectOwned`: the
 * project takes responsibility for this territory in this window, so the
 * entry may omit other authority packs that claim it.
 */
export interface CoverageEntry {
	packs: readonly Id[];
	effective: Interval;
	partial?: true;
	projectOwned?: true;
}
export interface Release {
	id: string;
	hash: Hash;
	publishedAt: Instant;
	signature: string;
	packs: readonly { id: Id; hash: Hash }[];
	coverage: Readonly<Record<Territory, readonly CoverageEntry[]>>;
	/** Territory table incl. groups (EU, EEA, US) with containment. */
	territories: Hash;
	catalogue: Hash;
	purposeDefaults: Hash;
	engine: string;
	/** Every ages bound and unknownAgeAs value, sorted. */
	ageBounds: readonly number[];
}

/** `id` is local; the qualified key is `${service}/${id}`. */
export interface Operation {
	id: Id;
	purpose: Purpose;
	alsoServes?: readonly Purpose[];
	facts?: Facts;
}
/** The base operation `${id}` always exists. */
export interface Service {
	id: Id;
	vendor: Id;
	purpose: Purpose;
	alsoServes?: readonly Purpose[];
	catalogue?: Id;
	options?: Record<string, unknown>;
	facts?: Facts;
	operations?: readonly Operation[];
}
/** Project-defined; never a catalogue id. */
export interface Vendor {
	id: Id;
	name: string;
	legalName: string;
	privacyPolicyUrl: string;
}
export interface FactsAttestation {
	kind: 'facts';
	service: Id | '*';
	operation?: Id;
	/** At least one of `facts`, `purpose`; '*' carries dataCategories only. */
	facts?: Facts;
	purpose?: Purpose;
	/**
	 * Required when the service is catalogue-backed: `attestation-basis`
	 * digest of the catalogue values at the attested fact paths across its
	 * target (the named operation, else every operation of the service), plus
	 * the target's catalogue purpose when `purpose` is set, taken when
	 * approved.
	 */
	basis?: Hash;
	note: string;
	by: string;
	approvedBy: string;
	approvedAt: Instant;
	effective: Interval;
}
export interface NotCoveredAttestation {
	kind: 'not-covered';
	pack: Id;
	note: string;
	by: string;
	approvedBy: string;
	approvedAt: Instant;
	effective: Interval;
}
export type Attestation = FactsAttestation | NotCoveredAttestation;
/**
 * Targets every operation and purpose matching all given selectors (none =
 * all); `requirement` emits one constraint per target and activity (the
 * given one, else each in acts(o, q), else 'processing').
 */
export interface Tighten {
	where: readonly (Territory | 'world')[];
	operation?: Id;
	purpose?: Purpose;
	activity?: Activity;
	requirement?: Requirement;
	settings?: PolicySettings;
	disableExceptions?: readonly Id[];
}
export type AdapterKind = 'google-consent-mode' | 'iab-gpp' | 'iab-tcf';

export interface AdapterConfig {
	kind: AdapterKind;
	version: string;
	where?: readonly (Territory | 'world')[];
	options?: Record<string, unknown>;
	/** Disables this adapter kind for the places `where` covers; carries no `options`. */
	disabled?: true;
}

/** One adapter entry resolved for a place (without `where`). */
export interface ResolvedAdapter {
	kind: AdapterKind;
	version: string;
	options?: Record<string, unknown>;
}
/**
 * Where a Card sits: a bottom corner or the centre. `start` and `end` are
 * logical and follow the page's writing direction.
 */
export type CardPosition = 'start' | 'end' | 'center';
/** The viewport edge a Banner occupies. */
export type BannerEdge = 'top' | 'bottom';
/** The viewport side a Drawer slides in from; `start` and `end` are logical. */
export type DrawerSide = 'top' | 'bottom' | 'start' | 'end';
/**
 * `inset` floats a Banner, Drawer or phone sheet off the edges it touches
 * with rounded corners; `flush` runs it edge to edge. A Card is always inset.
 */
export type EdgeStyle = 'inset' | 'flush';
/** Lowercase `#rrggbb` hex colour. */
export type HexColor = `#${string}`;
/** Complete colour palette for one colour scheme; all five tokens are required. */
export interface Palette {
	/** The banner's background. */
	surface: HexColor;
	/** Titles and body text. */
	text: HexColor;
	/** Secondary text. */
	textMuted: HexColor;
	/** The banner's edge and dividers. */
	border: HexColor;
	/** Filled buttons and switches that are on. */
	button: HexColor;
}
/** Visual treatment for consent buttons. */
export type ButtonStyle = 'filled' | 'outlined' | 'ghost';
/** Whether Accept stands out over Reject or carries equal visual weight. */
export type ButtonEmphasis = 'equal' | 'accept';
/**
 * How the prompt's footer meets its body: `'divided'` (stock) draws a hairline
 * and a tinted band behind the actions; `'seamless'` draws neither and drops
 * the footer's own top gap so the prompt reads as one surface. Open choices
 * stay seamless with a quick background fade above the footer instead of a
 * hairline divider.
 */
export type FooterStyle = 'divided' | 'seamless';
/**
 * Fallback visual tokens for a place: the SDK applies a field only where the
 * site's own code sets nothing. Every field is optional; absent means the
 * policy says nothing and the SDK's stock look applies. `emphasis: 'accept'`
 * is overruled to `'equal'` wherever the resolved `equalProminence` duty is
 * `true`.
 */
export interface Appearance {
	light?: Palette;
	dark?: Palette;
	/** Banner corners, px (`0..9999`; `9999` means fully round). */
	radius?: number;
	/** Button corners, px (`0..9999`; `9999` means a pill). */
	buttonRadius?: number;
	buttonStyle?: ButtonStyle;
	emphasis?: ButtonEmphasis;
	footer?: FooterStyle;
	/** Optional footer artwork. A required right icon always wins. */
	footerIcon?: 'ca-privacy-options' | 'choicemark';
}
/**
 * The consent prompt's container: the stock UI's Card, Banner or Drawer,
 * every field set. It is exactly the `container` the SDK's layout resolver
 * (`resolveLayout` in `@inth/sdk-core`) takes, which keeps the phone layout,
 * blocking and the other legal limits.
 */
export type Container =
	| { type: 'card'; position: CardPosition }
	| { type: 'banner'; edge: BannerEdge }
	| { type: 'pill'; edge: BannerEdge }
	| { type: 'drawer'; side: DrawerSide };
/**
 * A site's choice of container for the places `where` names (none = every
 * place). The most specific entry for a place wins (D15); with none, the
 * envelope carries `DEFAULT_CONTAINER` (a Card in the `start` corner).
 * Layout is the site's choice, never the pack's or the first layer's.
 */
export interface PresentationEntry {
	where?: readonly (Territory | 'world')[];
	container: Container;
	/** Absent = `inset`. */
	edgeStyle?: EdgeStyle;
	/**
	 * `true` gives the first layer a Close control, which the stock UI
	 * draws as a × in the container's corner. Absent = `false`: the first
	 * layer ends with its decision or acknowledgement alone. What closing
	 * records is the pack's (`onClose`), never the site's.
	 */
	close?: boolean;
	/**
	 * `true` asks the prompt to block the page until the visitor answers.
	 * Absent = `false`. Has effect only where the resolved `pageBlocking`
	 * duty is `allowed`; where it is `forbidden` (or absent), the resolved
	 * value is `false`.
	 */
	block?: boolean;
	/**
	 * Optional purposes whose unanswered switches start on as a display default.
	 * `necessary` is not allowed and duplicates are refused; stored sorted.
	 * Absent or empty = none. Has effect only where the resolved `preselected`
	 * duty is `allowed`; where it is `forbidden` or absent, the resolved value
	 * is `[]`. Never grants consent or opens a gate.
	 */
	preselected?: readonly OptionalPurpose[];
	/**
	 * Fallback visual tokens for the place; absent means the policy says
	 * nothing and the SDK's stock look applies. `emphasis: 'accept'` is
	 * overruled to `'equal'` where the resolved `equalProminence` duty is
	 * `true`.
	 */
	appearance?: Appearance;
}

/** §10.9: an approved fallback mode. */
export type FallbackConfig =
	| { mode: 'notice-only'; approvedBy: string; approvedAt: Instant }
	| {
			mode: 'none';
			/** Absent = 'withhold' (D25). */
			unknownLocation?: 'same' | 'withhold';
			approvedBy: string;
			approvedAt: Instant;
	  };

/** Per-language wording slot overrides (`[language][slot] -> text`). */
export type WordingMap = Readonly<
	Record<Bcp47, Readonly<Record<string, string>>>
>;

/**
 * Per-place wording overrides for the places `where` names (none = every
 * place). The most specific entry for a place wins (D15); any slot it does
 * not set falls back to `ProjectConfig.wording`, then the stock template.
 * Locked slots stay locked.
 */
export interface WordingEntry {
	where?: readonly (Territory | 'world')[];
	wording: WordingMap;
}

export interface ProjectConfig {
	schema: 2;
	release: { channel: 'stable' | 'preview' } | { pin: Hash };
	/** Written only by the release process (§10.8). */
	holds?: readonly { path: string; release: Hash }[];
	services: readonly Service[];
	vendors?: readonly Vendor[];
	/** Approved only. */
	attestations: readonly Attestation[];
	tighten: readonly Tighten[];
	/** Absent = never re-ask; `t + reaskAfter >= t + refusalMin` for every t. */
	reaskAfter?: Period;
	/** Absent = withhold (D6). */
	fallback?: FallbackConfig;
	wording?: WordingMap;
	/** Per-place wording overrides layered over `wording` (most specific `where` wins). */
	wordingOverrides?: readonly WordingEntry[];
	adapters?: readonly AdapterConfig[];
	/** Only rights with `agentPermissionMayBeRequired`. */
	agentOptOutRequiresSignedPermission?: {
		approvedBy: string;
		approvedAt: Instant;
	};
	presentation?: readonly PresentationEntry[];
}

// ---------------------------------------------------------------------------
// Implementation types: resolved output (spec §3, §10.12; impl/sdk.md §1.3).

/** Base `${service}`, declared `${service}/${op}`, synthetic `purpose:${q}`. */
export type OperationKey = string;

/** One emitted row (spec §3 `emit`). */
export interface Constraint {
	operation: OperationKey;
	purpose: Purpose;
	activity: Activity;
	requirement: Requirement;
	grantBy: Actor;
	separate: boolean;
	/** The pack that emitted it, or 'project' for a tighten entry. */
	pack: Id;
	sources: readonly Id[];
}

export interface RightTarget {
	operation: OperationKey;
	purpose: Purpose;
	activity: Activity;
}

export interface ResolvedRight extends Right {
	pack: Id;
	/**
	 * Every operation (synthetic included) whose own-pack activities include
	 * one of this right's (D1). Rights block only these.
	 */
	targets: readonly RightTarget[];
}

/**
 * A GPC handling bound to an activity and a right that covers it. It
 * blocks only that right's targets with this activity (D1).
 */
export interface SignalBinding {
	signal: 'gpc';
	activity: Activity;
	handling: 'honored' | 'required';
	right: Id;
}

export interface CoverageStatus {
	territory: Territory | null;
	status: 'active' | 'expired' | 'fallback' | 'unknown';
	entry?: Interval;
}

/**
 * §10.4: a notice version is the hash of the notice's template-set slots in
 * every language plus the operations it discloses, per scope.
 */
export interface NoticeVersion {
	/**
	 * The qualified row id naming the notice (`${packId}:${rowId}`, §10.12),
	 * or the reserved `@settings-link` for the settings-link notice (§10.4).
	 */
	id: Id;
	/** `notice:…` */
	version: Hash;
	placement: 'first-layer' | 'persistent-link';
	scope: 'device' | 'known-person';
	/** Sorted operation keys the notice discloses. */
	operations: readonly OperationKey[];
}

export interface ResolvedOperation {
	key: OperationKey;
	service: Id | null;
	vendor: Id | null;
	/** purposes(o) after attestation and the unattested-necessary rule. */
	purposes: readonly Purpose[];
	synthetic: boolean;
	/** acts(o, q, p) unioned over purposes, per pack. */
	activitiesByPack: Readonly<Record<Id, readonly Activity[]>>;
	/**
	 * Semantics flags this operation needs (§10.12), sorted; absent when
	 * none. A client lacking one keeps the operation off (D11).
	 */
	requires?: readonly string[];
}

export interface ResolvedPolicy {
	engine: string;
	artifact: Hash;
	coverage: CoverageStatus;
	age: { input: AgeInput; normalised: AgeInput };
	operations: readonly ResolvedOperation[];
	constraints: readonly Constraint[];
	rights: readonly ResolvedRight[];
	signals: readonly SignalBinding[];
	settings: ResolvedSettings;
	/** Notice versions per notice and scope (§10.4). */
	notices: readonly NoticeVersion[];
	/** The template set the notice versions were computed from, if any. */
	templateSet: Hash | null;
	/** Project `reaskAfter`; absent = never re-ask. */
	reaskAfter?: Period;
	/** The approved config field (§10.7); covers rights with agentPermissionMayBeRequired. */
	agentOptOutRequiresSignedPermission: boolean;
	/** The most specific `presentation` entry's container for the place, else `DEFAULT_CONTAINER`. */
	container: Container;
	/** That entry's edge style, else `inset`. */
	edgeStyle: EdgeStyle;
	/** That entry's `close`, else `false`: the first layer offers a Close control. */
	close: boolean;
	/** That entry's `block` when `pageBlocking` is `allowed`, else `false`. */
	block: boolean;
	/** That entry's sorted `preselected` purposes when `preselected` duty is `allowed`, else `[]`. */
	preselected: readonly OptionalPurpose[];
	/** That entry's fallback visual tokens (with `emphasis` overruled to `'equal'` under `equalProminence`), absent when none. */
	appearance?: Appearance;
	/** `terms` of the most specific authority by territory containment (D15). */
	terms?: Pack['terms'];
	/** Resolved adapter entries for the place, sorted by kind; absent when none apply. */
	adapters?: readonly ResolvedAdapter[];
	/** Over everything above except `coverage.territory` and `explain`; excludes `at`. */
	hash: Hash;
	explain?: Explanation;
}

export interface ExplainFact {
	fact: string;
	value: unknown;
	layer: 'default' | 'catalogue' | 'option' | 'declared' | 'attestation';
	trusted: boolean;
}

/** §10.12, version 1. */
export interface Explanation {
	version: 1;
	coverage: CoverageStatus;
	age: { input: AgeInput; normalised: AgeInput; from?: Id };
	operations: readonly {
		operation: OperationKey;
		purpose: Purpose;
		facts: readonly ExplainFact[];
		interpretations: readonly {
			row: Id;
			result: 'true' | 'unknown' | 'false';
			counted: boolean;
		}[];
		constraints: readonly {
			row: Id;
			kind: 'default' | 'exception' | 'raise' | 'tighten';
			activity: Activity;
			requirement: Requirement;
			grantBy: Actor;
			separate: boolean;
			sources: readonly Id[];
		}[];
		unmatchedExceptions: readonly { row: Id; failing: readonly number[] }[];
	}[];
	rights: readonly {
		right: Id;
		because: readonly { operation: OperationKey; activity: Activity }[];
	}[];
	settings: readonly { setting: string; rows: readonly Id[]; rule: string }[];
}

/** §10.12: compile errors and warnings. */
export interface CompileIssue {
	code: string;
	path: string;
	cases: readonly unknown[];
}
