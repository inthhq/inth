/**
 * The mobile consent snapshot: the one immutable value the native cores own
 * and the JavaScript layer renders.
 *
 * This is the shape on the wire. It is the kernel snapshot from `@inth/sdk/engine`
 * restricted to the fields that matter on device, plus the lifecycle flags a
 * native gate needs (`ready`, `policyPending`) and the IAB slot, which carries
 * the vendor list a device was served. The native cores serialize exactly this
 * object from `getSnapshot()`; the JavaScript layer never derives it.
 */

import type { NativeIABChoices } from './commit-payload.model';
import type {
	AllConsentNames,
	ConsentState,
	ConsentSubject,
	ExplicitChoice,
	KernelActiveUI,
	KernelModel,
	KernelTranslations,
	LocationResponse,
	OptOutRecord,
	OptionalConsentCategory,
	PolicyResolutionStatus,
	PromptRequirement,
	RestrictionReason,
} from './consent-vocabulary.model';
import type { GlobalVendorList } from './global-vendor-list.model';
import type { NativeOverrides } from './native-overrides.model';

/**
 * Consent model enforced on device.
 *
 * Native IAB authority can report `iab`. An IAB policy without usable native
 * authority can still report `opt-in` for category evaluation. Read effective
 * permissions and native vendor gates rather than treating the model as a grant.
 */
export type NativeModel = KernelModel;

/**
 * Explainability half of the policy resolution, as carried on the snapshot.
 *
 * The matched rule itself stays on the native side. The JavaScript layer only
 * needs to know whether a rule matched and which one, so it can show
 * explainability and decide when a re-prompt is owed.
 */
export interface SnapshotResolution {
	/** Resolution outcome, shared with the kernel's vocabulary. */
	readonly status: PolicyResolutionStatus;
	/** Identifier of the matched policy, `null` when nothing matched. */
	readonly policyId: string | null;
	/** Fingerprint of the matched rule, `null` when nothing matched. */
	readonly fingerprint: string | null;
	/** Why the resolution failed. Present only when `status` is `failed`. */
	readonly reason?: PolicyResolutionFailure;
	/**
	 * The matched rule's `surface`, in the canonical form `@inth/sdk-schema`
	 * reads: the container's position, edge or side filled in, a card's edge
	 * style dropped, and a blocking constraint the rule already implies
	 * dropped. Absent when the rule has none.
	 */
	readonly surface?: SnapshotPolicySurface;
	/**
	 * The phone layout {@link SnapshotResolution.surface} resolves to with no
	 * host presentation, as `resolveLayout` in `@inth/sdk-core` answers it.
	 * Present exactly when `surface` is. The stock native presenters do not
	 * draw it yet: their first layer is always a modal screen.
	 */
	readonly layout?: SnapshotPolicyLayout;
}

/** Corners a card may sit in. `start` and `end` follow the writing direction. */
export const POLICY_CARD_POSITIONS = ['start', 'end', 'center'] as const;
/** Edges a banner may occupy. */
export const POLICY_BANNER_EDGES = ['bottom', 'top'] as const;
/** Sides a drawer may slide in from. */
export const POLICY_DRAWER_SIDES = ['bottom', 'top', 'start', 'end'] as const;
/** Container types, as `ConsentContainerType` in `@inth/sdk-schema`. */
export const POLICY_CONTAINER_TYPES = ['card', 'banner', 'drawer'] as const;
/**
 * How the stock native screens draw the first layer and the notice, as
 * `ConsentTheme.presentation`: a full page, or a card at the bottom of the
 * screen over the app.
 */
export const NATIVE_PRESENTATIONS = ['fullPage', 'card'] as const;

/** One of {@link NATIVE_PRESENTATIONS}. */
export type NativePresentation = (typeof NATIVE_PRESENTATIONS)[number];

/** Edge styles, as `ConsentEdgeStyle` in `@inth/sdk-schema`. */
export const POLICY_EDGE_STYLES = ['inset', 'flush'] as const;
/** Blocking constraints, as `ConsentBlockingConstraint` in `@inth/sdk-schema`. */
export const POLICY_BLOCKING_CONSTRAINTS = [
	'forbidden',
	'allowed',
	'required',
] as const;
/** Resolved placements, as `ConsentPlacement` in `@inth/sdk-core`. */
export const POLICY_PLACEMENTS = [
	'card-start',
	'card-end',
	'card-center',
	'banner-bottom',
	'banner-top',
	'drawer-bottom',
	'drawer-top',
	'drawer-start',
	'drawer-end',
] as const;
/** Resolved flows, as `ConsentFlow` in `@inth/sdk-core`. */
export const POLICY_FLOWS = ['expand-in-place', 'all-in-one'] as const;

/**
 * The consent prompt's container with every field set: a Card in a corner
 * or the centre, a Banner or a Pill on an edge, or a Drawer from a side.
 * The native SDKs read a Pill as a Banner on the same edge. Under
 * contract 2 it is the site's choice from the project config, carried by
 * the envelope (`Container` in `@inth/policies`).
 */
export type PolicyContainer =
	| {
			readonly type: 'card';
			readonly position: (typeof POLICY_CARD_POSITIONS)[number];
	  }
	| {
			readonly type: 'banner';
			readonly edge: (typeof POLICY_BANNER_EDGES)[number];
	  }
	| {
			readonly type: 'pill';
			readonly edge: (typeof POLICY_BANNER_EDGES)[number];
	  }
	| {
			readonly type: 'drawer';
			readonly side: (typeof POLICY_DRAWER_SIDES)[number];
	  };

/**
 * A container as the native SDKs report it. They read a Pill as a Banner on
 * the same edge, so a snapshot never carries one.
 */
export type NativePolicyContainer = Exclude<PolicyContainer, { type: 'pill' }>;

/** A policy rule's `surface`, as `ResolvedPolicySurface` in `@inth/sdk-schema`. */
export interface SnapshotPolicySurface {
	/** Container the prompt uses when the host picks none. */
	readonly container?: NativePolicyContainer;
	/** Edge style when the host picks none. Never beside a card. */
	readonly edgeStyle?: (typeof POLICY_EDGE_STYLES)[number];
	/** Hard constraint on blocking the app until a choice is made. */
	readonly blocking?: (typeof POLICY_BLOCKING_CONSTRAINTS)[number];
}

/** A resolved layout, as `ResolvedConsentLayout` in `@inth/sdk-core` less its diagnostics. */
export interface SnapshotPolicyLayout {
	readonly type: (typeof POLICY_CONTAINER_TYPES)[number];
	readonly placement: (typeof POLICY_PLACEMENTS)[number];
	readonly flow: (typeof POLICY_FLOWS)[number];
	/** Whether the prompt blocks the app until a choice is made. */
	readonly blocking: boolean;
	readonly edgeStyle: (typeof POLICY_EDGE_STYLES)[number];
}

/** Why a policy resolution failed, as the kernel's `PolicyResolutionFailure` names it. */
export const POLICY_RESOLUTION_FAILURES = [
	'invalid-configuration',
	'insufficient-inputs',
	'transport',
	'unsupported-contract',
	'invalid-payload',
] as const;

/** One of {@link POLICY_RESOLUTION_FAILURES}. */
export type PolicyResolutionFailure =
	(typeof POLICY_RESOLUTION_FAILURES)[number];

/**
 * Privacy signals the native cores honor.
 *
 * Mirrors `KernelPrivacySignals` in `@inth/sdk/engine`. The three members are not
 * interchangeable and a gate must read `active`:
 *
 * - `detected` is what the device reported. On mobile there is no user-agent
 *   flag to read, so this is the host app's report, or what `/init` resolved.
 * - `override` is {@link NativeOverrides.gpc}, `null` when the app set none.
 * - `active` is the value the evaluator honors: the override when set, else
 *   the detection.
 */
export interface NativeGpcSignal {
	/** Signal the device or backend reported. */
	readonly detected: boolean;
	/** Explicit override from {@link NativeOverrides.gpc}, or `null`. */
	readonly override: boolean | null;
	/** Signal the evaluator honors: the override when set, else the detection. */
	readonly active: boolean;
}

/**
 * Privacy signals the native cores honor.
 */
export interface NativePrivacySignals {
	readonly gpc: NativeGpcSignal;
}

/**
 * Failure the native core is holding, if any.
 *
 * A failed init does not throw into the app. It sets `error`, keeps
 * `policyPending` true, and leaves every optional category denied.
 */
export interface NativeSnapshotError {
	readonly code: string;
	readonly message: string;
}

/**
 * The IAB half of a snapshot.
 *
 * This React Native snapshot projection carries the GVL disclosure only.
 * CMP configuration, committed TC Strings and purpose/vendor vectors remain in
 * native authority; their absence here does not mean the native core lacks them.
 * Use native IAB APIs and gates for consent decisions. Holding a GVL is not a grant.
 */
export interface NativeIABState {
	/** Global Vendor List (IAB-registered vendors + purposes), or `null`. */
	readonly gvl: GlobalVendorList | null;
	/**
	 * The current committed TCF decision, or `null` when none is current. The
	 * bridge adds it beside the core's `gvl`; a binary older than this field
	 * omits it, which the client reads as `null`.
	 */
	readonly committed: NativeIABCommittedConsent | null;
	/**
	 * Whether a headless draft can be edited and saved now: an IAB policy, CMP
	 * configuration, a vendor list that is still usable, a current Additional
	 * Consent list where one is required, a {@link NativeIABState.disclosure},
	 * and nothing in {@link NativeIABState.headlessUnsupported}. `false` while
	 * the list is stale or offline; refresh, then offer controls again. A binary
	 * older than this field cannot commit a headless draft and reads as `false`.
	 */
	readonly editable: boolean;
	/**
	 * What a custom screen built on this snapshot could not disclose, so
	 * `editable` stays `false` for as long as the list is not empty. This
	 * release's binaries always send `[]`: they carry publisher restrictions and
	 * Additional Consent providers in {@link NativeIABState.disclosure}. A
	 * binary from before `disclosure` lists `'publisher-restrictions'` or
	 * `'additional-consent-providers'` here; use the stock screens there. A
	 * binary older than this field reads as `[]`; it is not `editable` either.
	 */
	readonly headlessUnsupported: readonly NativeIABHeadlessGap[];
	/**
	 * What Accept all saves on the current list, as the native core builds it:
	 * every live partner's bases under the publisher's disclosure and
	 * restrictions. `null` exactly when {@link NativeIABState.editable} is false.
	 */
	readonly acceptAll: NativeIABChoices | null;
	/**
	 * The native core's own disclosure, the one the stock screens draw: each
	 * vendor's legal bases after publisher restrictions, the Additional Consent
	 * providers, partner counts per purpose and the first-layer summary. Show
	 * these rather than the raw `gvl` declarations. `null` while no IAB policy
	 * and configuration apply, and from a binary older than this field.
	 */
	readonly disclosure: NativeIABDisclosure | null;
	/**
	 * Partners the publisher declares outside the Global Vendor List, as `/init`
	 * served them. They get their own consent and legitimate-interest choices
	 * (`customVendorConsents`, `customVendorLegitimateInterests`), which native
	 * keeps beside the TC String, and their purposes count toward which purposes
	 * decide a category, as on the web. A binary older than this field reads as
	 * `[]`.
	 */
	readonly customVendors: readonly NativeIABCustomVendor[];
}

/**
 * A custom (non-IAB) vendor: `NonIABVendor` in `@inth/sdk/schema`, with `id` always
 * a string, as the web keys its consent maps (`String(vendor.id)`).
 */
export interface NativeIABCustomVendor {
	readonly id: string;
	readonly name: string;
	readonly privacyPolicyUrl: string;
	/** IAB purposes it asks consent for. */
	readonly purposes: readonly number[];
	/** IAB purposes it claims under legitimate interest. */
	readonly legIntPurposes: readonly number[];
	readonly specialFeatures: readonly number[];
	readonly features: readonly number[];
	readonly dataCategories: readonly number[];
	readonly description?: string;
	readonly cookieMaxAgeSeconds?: number;
	readonly dataRetentionDays?: number;
	readonly usesCookies: boolean;
	readonly usesNonCookieAccess: boolean;
}

/**
 * A configuration a binary from before {@link NativeIABState.disclosure}
 * could not give a headless IAB screen: publisher restrictions, or
 * Additional Consent providers on the served list.
 */
export type NativeIABHeadlessGap =
	| 'additional-consent-providers'
	| 'publisher-restrictions';

/**
 * One vendor's legal bases after publisher restrictions, as the native gates
 * evaluate them. Every list is ascending.
 */
export interface NativeIABVendorDisclosure {
	/** Purposes the vendor asks consent for. Offer a vendor consent switch only when not empty. */
	readonly consentPurposes: readonly number[];
	/**
	 * Purposes the vendor relies on legitimate interest for. Offer a vendor
	 * legitimate-interest (objection) switch only when not empty.
	 */
	readonly legitimateInterestPurposes: readonly number[];
	/** Purposes a publisher restriction does not allow this vendor at all. */
	readonly notAllowedPurposes: readonly number[];
	/**
	 * Purposes the vendor declares on legitimate interest that a restriction
	 * moved to consent. Each is also in `consentPurposes`.
	 */
	readonly consentRequiredPurposes: readonly number[];
	/**
	 * Purposes the vendor declares on consent that a restriction moved to
	 * legitimate interest. Each is also in `legitimateInterestPurposes`.
	 */
	readonly legitimateInterestRequiredPurposes: readonly number[];
}

/** Partners per purpose after publisher restrictions. */
export interface NativeIABPurposePartnerCounts {
	/** Vendors that ask for consent, plus Google ad tech providers for purposes 1, 3 and 4. */
	readonly consentPartnerCount: number;
	/** Vendors that rely on legitimate interest. */
	readonly legitimateInterestPartnerCount: number;
}

/** A Google Additional Consent provider, which is not on the IAB vendor list. */
export interface NativeAdTechProvider {
	/** Google's provider ID. */
	readonly id: number;
	readonly name: string;
	/** The provider's privacy policy. */
	readonly policyUrl: string;
}

/**
 * What the stock native screens show for an IAB policy, from the native
 * core's own projection. A headless screen reads it instead of deriving
 * legal bases from the raw vendor list.
 */
export interface NativeIABDisclosure {
	/** Active vendors in the served list, by vendor ID. */
	readonly vendors: Readonly<Record<string, NativeIABVendorDisclosure>>;
	/** Partner counts for each of {@link NativeIABDisclosure.declaredPurposeIds}, by purpose ID. */
	readonly purposes: Readonly<Record<string, NativeIABPurposePartnerCounts>>;
	/**
	 * Purposes some vendor declares, plus 1, 3 and 4 when Additional Consent
	 * providers are listed: the purposes the second layer lists. Ascending.
	 */
	readonly declaredPurposeIds: readonly number[];
	/** Special features some vendor declares. Ascending. */
	readonly declaredSpecialFeatureIds: readonly number[];
	/**
	 * Google Additional Consent providers to list apart from IAB vendors, with
	 * a switch and privacy-policy link each. `null` when none are configured.
	 */
	readonly adTechProviders: readonly NativeAdTechProvider[] | null;
	/**
	 * Purposes 1, 3 and 4: native records every provider as off unless all
	 * three have consent. Say so beside the provider list.
	 */
	readonly adTechProviderPurposeIds: readonly number[];
	/** The first layer's partner count and purpose, stack and feature names. */
	readonly bannerSummary: {
		/** IAB vendors and Additional Consent providers together. */
		readonly vendorCount: number;
		readonly displayItems: readonly string[];
		/** How many names the cap left out, for an "and N more" line. */
		readonly remainingCount: number;
	};
	/**
	 * The longest a saved decision and its TC String stay in use on this
	 * device, in whole days, from the policy's choice validity. `null` when no
	 * limit applies.
	 */
	readonly consentStorageMaxDays: number | null;
	/** The two-letter upper-case language of the list's names and descriptions. */
	readonly language: string;
}

/** The committed TCF decision a headless IAB screen shows and reopens with. */
export interface NativeIABCommittedConsent {
	/** The encoded TC String, the same one native writes to the storage bus. */
	readonly tcString: string;
	/** The Google Additional Consent string, or `null`. */
	readonly addtlConsent: string | null;
	/** The selection the TC String encodes. */
	readonly choices: NativeIABChoices;
}

/**
 * The subject as the native cores publish it.
 *
 * The kernel's `ConsentSubject` without `identityProvider`: neither native
 * subject model stores one, so no native snapshot can carry it, and declaring
 * it would promise a key the bridge never sends.
 */
export type NativeConsentSubject = Omit<ConsentSubject, 'identityProvider'>;

/**
 * The immutable snapshot `getSnapshot()` returns as a JSON string.
 *
 * `ready` and `policyPending` are the two flags a gate must consult: while
 * either is unset, every optional category reads `false`. `revision` is
 * monotonic and is the only value an event needs to carry, because
 * subscribers pull the snapshot instead of receiving a copy of it.
 */
export interface ConsentSnapshot {
	/** Monotonic revision, bumped on every native mutation. */
	readonly revision: number;
	/** `true` until the first init resolves a policy. */
	readonly policyPending: boolean;
	/**
	 * `false` until hydration found a stored envelope or the first init
	 * resolved. It latches: a later failed refresh does not clear it.
	 */
	readonly ready: boolean;
	/** Model the evaluator applies. */
	readonly model: NativeModel;
	/** Surface the UI should render, if any. */
	readonly activeUI: KernelActiveUI;
	/** Interaction the active policy still requires. */
	readonly promptRequirement: PromptRequirement;
	/** Effective permissions every gate reads. */
	readonly effectivePermissions: ConsentState;
	/** Latest per-category receipts. Only accept, reject and save write it. */
	readonly explicitChoice: ExplicitChoice | null;
	/**
	 * Categories the consent surfaces list: `necessary` first, then the categories
	 * of the resolved policy scope the app's declared scope survives. The native
	 * core decides this list the way the web dialog decides its own, so a name the
	 * policy does not govern is never rendered. `null` only while no configuration
	 * has been installed, where the UI lists every category it knows.
	 */
	readonly consentCategories: readonly AllConsentNames[] | null;
	/** Categories denied regardless of grants, with the reason. */
	readonly restrictions: Partial<
		Record<OptionalConsentCategory, readonly RestrictionReason[]>
	>;
	/** Explainability for how the policy was matched. */
	readonly resolution: SnapshotResolution;
	/** Signed token for write-time consistency, sent back on save. */
	readonly policySnapshotToken: string | null;
	/** Subject identifiers, carried once. */
	readonly subject: NativeConsentSubject | null;
	/** Geographic context reported by the backend. */
	readonly location: LocationResponse | null;
	/** Geographic, language, and GPC overrides in effect. */
	readonly overrides: NativeOverrides;
	/** Effective privacy signals. */
	readonly privacySignals: NativePrivacySignals;
	/** Resolved translation bundle. */
	readonly translations: KernelTranslations | null;
	/** Earliest future time (epoch ms) that can change permissions. */
	readonly nextDeadline: number | null;
	/**
	 * Durable opt-out record, or `null` when none is held. A binary built before
	 * this field existed omits it, and the client reads that as `null`.
	 */
	readonly optOut: OptOutRecord | null;
	/** Epoch milliseconds of the last evaluation. */
	readonly evaluatedAt: number;
	/** Failure the core is holding, or `null`. */
	readonly error: NativeSnapshotError | null;
	/**
	 * IAB TCF state: the vendor list this device was served, or `null`.
	 *
	 * `null` is a real answer, and there is one way to hold it: no `/init` has served a
	 * `gvl` this build could read. That is the ordinary answer for every policy whose
	 * model is not `iab`, because the backend embeds a list only while it is.
	 *
	 * Both cores fold a served list onto this key and keep it when a later `/init`
	 * serves none. The disclosure a subject was already shown is drawn out of that
	 * document, so dropping it would change a claim the subject was given without the
	 * subject doing anything, and only a reset takes it back. Kotlin keeps the bytes
	 * under the stored envelope's own `gvl` key and puts them back here on hydration,
	 * so the encrypted blob carries one copy of the largest thing in it and a device
	 * upgrading from a build that kept the list only there keeps its disclosure.
	 *
	 * A host app's own code reads the same document off the same state: Kotlin's
	 * `ConsentCore.vendorListBody()` and Swift's `globalVendorList()` are both the
	 * snapshot field, which is what keeps a disclosure drawn natively and one drawn
	 * through this bridge naming the same vendors.
	 *
	 * The key is never absent: a serialised `null` where there is no list is what lets
	 * a JavaScript layer that predates TCF avoid branching on an SDK version.
	 */
	readonly iab: NativeIABState | null;
	/**
	 * The IAB GPP string for this state, or `null`.
	 *
	 * `null` while GPP is off, which it is until the app turns it on with the Expo
	 * plugin's `gpp` option or the native `gpp` setting, and whenever no section
	 * applies. The native core derives it from the matched rule, the location and
	 * the committed TC String, and writes the same string to `IABGPP_HDR_GppString`.
	 * Read it with `useGPPString()`.
	 */
	readonly gppString: string | null;
	/**
	 * Who the stock "Consent by" tag credits, as the backend's `/init` sent it:
	 * `inth`, `c15t`, `consent` (an older name for `inth`) or `none`, which hides the
	 * tag. `null` until a backend names one. The web snapshot's `branding`; only the
	 * backend decides it. The Kotlin core sends it; a binary or core that does not
	 * leaves it out.
	 */
	readonly branding?: 'c15t' | 'consent' | 'inth' | 'none' | null;
	/**
	 * The `revision` at which the prompt owed now became owed, or `null` while nothing
	 * is owed.
	 *
	 * The native core sets it each time a prompt becomes owed again, including the same
	 * requirement owed again after an answer or a reset, so it tells a new owed prompt
	 * from one already presented even when the bridge delivered only the latest
	 * snapshot. It is native bookkeeping, not kernel state, and the bridge adds it. A
	 * binary built before it existed omits it, and the client reads that as `null`.
	 */
	readonly promptOwedSince: number | null;
	/**
	 * When each prompt surface was first shown in the native core's life, in epoch
	 * milliseconds, or `null` while it has not been. Web's `surfaceShownAt`. The
	 * stock screens do not report the dialog opening, so `dialog` stays `null`. A
	 * binary that predates it omits it, and the client reads both as `null`.
	 */
	/**
	 * Ids of the code-declared vendors the person switched off on this device,
	 * sorted. Web's `refusedServices`. Empty when none are, and on a binary
	 * that predates it.
	 */
	readonly refusedServices: readonly string[];
	/**
	 * Set while the project is an unclaimed temporary sandbox, with the time it
	 * stops answering (RFC 3339). Web's `unclaimed`. Consent works as usual until
	 * then; claim the project before you ship. `null` otherwise, and on a binary
	 * that predates it.
	 */
	readonly unclaimed: { readonly expiresAt: string } | null;
	readonly surfaceShownAt: {
		readonly banner: number | null;
		readonly dialog: number | null;
	};
	/**
	 * Under an IAB TCF policy, whether the committed TC String grants the
	 * `marketing` category: every TCF purpose it maps to that some vendor asks
	 * consent for, as `iabPurposesToInthConsents` in `@inth/sdk/iab` derives it.
	 * `null` outside IAB, before a TC String is saved, and on a binary that
	 * predates the field. The ATT sequence reads it; purpose vectors stay in
	 * native authority.
	 */
	readonly iabMarketingPurposes: boolean | null;
}

// ---------------------------------------------------------------------------
// Contract 2 (policies)
//
// Under contract 2 the consent session runs in JavaScript (Hermes) and these
// are the values it reads and hands the native core. They mirror the types of
// `@inth/sdk/session` and `@inth/policies` by structure, not by import, so
// this protocol stays free of the web packages;
// `__tests__/session-protocol.type-test.ts` fails when the two drift.

/** One of the five purposes; contract 2 names them as the categories do. */
export type SessionPurpose = AllConsentNames;

/** What an operation does with data (the policy-packs vocabulary). */
export type SessionActivity =
	| 'device-access'
	| 'processing'
	| 'sale'
	| 'share'
	| 'targeted-ads'
	| 'profiling'
	| 'sensitive-use';

/** What an operation needs before it may run. */
export type SessionRequirement =
	| 'exempt'
	| 'notice'
	| 'can-object'
	| 'opt-out'
	| 'consent'
	| 'prohibited';

/** Who may meet a consent constraint. */
export type SessionActor = 'person' | 'guardian' | 'self';

/** Which part of a subject's state a value belongs to. */
export type SessionScope = 'device' | 'known-person';

/** The site's age input: whole years, half-open, or `unknown`. */
export type SessionAgeInput =
	| 'unknown'
	| { readonly atLeast?: number; readonly below?: number };

/** One operation of the resolved policy; `purpose:<q>` keys are synthetic. */
export interface ClientPolicyOperation {
	readonly key: string;
	readonly service: string | null;
	readonly vendor: string | null;
	readonly purposes: readonly SessionPurpose[];
	readonly synthetic: boolean;
	readonly activitiesByPack: Readonly<
		Record<string, readonly SessionActivity[]>
	>;
	/** Semantics flags the operation needs; a client lacking one keeps it closed. */
	readonly requires?: readonly string[];
}

/** One resolved constraint: what an activity of an operation requires. */
export interface ClientPolicyConstraint {
	readonly operation: string;
	readonly purpose: SessionPurpose;
	readonly activity: SessionActivity;
	readonly requirement: SessionRequirement;
	readonly grantBy: SessionActor;
	readonly separate: boolean;
	readonly pack: string;
	readonly sources: readonly string[];
}

/** One resolved right (opt-out or limit) and the operations it blocks. */
export interface ClientPolicyRight {
	readonly id: string;
	readonly pack: string;
	readonly activities: readonly SessionActivity[];
	readonly targets: readonly {
		readonly operation: string;
		readonly purpose: SessionPurpose;
		readonly activity: SessionActivity;
	}[];
	readonly scope: 'device' | 'known-person' | 'both';
	readonly placement: readonly (
		| 'persistent-link'
		| 'settings'
		| 'first-layer'
	)[];
	readonly titles: Readonly<Record<string, string>>;
	readonly icon?: 'ca-privacy-options';
	readonly alternativeGroup?: string;
	readonly twoStepOptBackIn?: boolean;
	readonly agentPermissionMayBeRequired?: boolean;
}

/** One notice version, per notice and scope. */
export interface ClientPolicyNotice {
	readonly id: string;
	readonly version: string;
	readonly placement: 'first-layer' | 'persistent-link';
	readonly scope: SessionScope;
	readonly operations: readonly string[];
}

/** A GPC handling bound to an activity and the right that covers it. */
export interface ClientPolicySignal {
	readonly signal: 'gpc';
	readonly activity: SessionActivity;
	readonly handling: 'honored' | 'required';
	readonly right: string;
}

/**
 * The resolved policy `/init` sent, without `explain`, plus the grant
 * granularity per purpose (impl/sdk.md §2.2). The native core stores the
 * last one and gates from it before JavaScript starts.
 */
export interface ClientPolicy {
	readonly engine: string;
	readonly artifact: string;
	readonly hash: string;
	readonly coverage: {
		readonly territory: string | null;
		readonly status: 'active' | 'expired' | 'fallback' | 'unknown';
		readonly entry?: object;
	};
	readonly age: {
		readonly input: SessionAgeInput;
		readonly normalised: SessionAgeInput;
	};
	readonly operations: readonly ClientPolicyOperation[];
	readonly constraints: readonly ClientPolicyConstraint[];
	readonly rights: readonly ClientPolicyRight[];
	readonly signals: readonly ClientPolicySignal[];
	/** `ResolvedSettings`; period settings are lists of ISO 8601 periods. */
	readonly settings: object;
	readonly notices: readonly ClientPolicyNotice[];
	readonly templateSet: string | null;
	readonly reaskAfter?: string;
	readonly agentOptOutRequiresSignedPermission: boolean;
	/** The site's container for the place (its project `presentation`). */
	readonly container: PolicyContainer;
	readonly edgeStyle: (typeof POLICY_EDGE_STYLES)[number];
	readonly grantGranularity: Readonly<
		Record<SessionPurpose, 'purpose' | 'operation'>
	>;
	/** The place's fallback look (`Appearance`), absent when the policy sets none. */
	readonly appearance?: PolicyAppearance;
}

/** One colour scheme's palette in {@link PolicyAppearance}, as `#rrggbb` colours. */
export interface PolicyPalette {
	readonly surface: string;
	readonly text: string;
	readonly textMuted: string;
	readonly border: string;
	readonly button: string;
}

/**
 * A policy's fallback look, as `Appearance` in `@inth/policies`: a palette per colour
 * scheme, the corner radii and the button style and emphasis. The stock native screens
 * apply it under the app's own theme.
 */
export interface PolicyAppearance {
	readonly light?: PolicyPalette;
	readonly dark?: PolicyPalette;
	readonly radius?: number;
	readonly buttonRadius?: number;
	readonly buttonStyle?: 'filled' | 'outlined' | 'ghost';
	readonly emphasis?: 'equal' | 'accept';
	readonly footer?: 'divided' | 'seamless';
}

/** Session lifecycle: `refreshing` while a new `/init` is in flight. */
export const SESSION_STATUSES = [
	'pending',
	'ready',
	'refreshing',
	'failed',
] as const;

/** One of {@link SESSION_STATUSES}. */
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** What the first layer owes: nothing, a notice, or a choice. */
export type FirstLayer = 'none' | 'notice' | 'choice';

/** What every session subscriber receives. */
export interface SessionView {
	readonly status: SessionStatus;
	readonly contract: 1 | 2;
	/** The last server revision (`root` for a subject with no events). */
	readonly revision: string;
	/** Acts not yet acknowledged by the server. */
	readonly pending: number;
	readonly firstLayer: FirstLayer;
	/** The policy hash, or `null` before the first `/init`. */
	readonly policy: string | null;
	/** The view is for another age than the current input: every gate reads closed. */
	readonly held: boolean;
}

/** The kinds of control an envelope lists (impl/sdk.md §4.1). */
export type EnvelopeControlKind =
	| 'accept-all'
	| 'reject-all'
	| 'settings-link'
	| 'purpose-switch'
	| 'operation-switch'
	| 'separate-switch'
	| 'consent-step'
	| 'objection-switch'
	| 'right-link'
	| 'notice-at-collection-link'
	| 'acknowledge'
	| 'close'
	| 'signal-status';

/** Why a switch is locked. */
export type EnvelopeLockReason =
	| 'exempt'
	| 'right-exercised'
	| 'signal-active'
	| 'prohibited'
	| 'needs-guardian';

/** One control any UI must offer (impl/sdk.md §4.1). */
export interface EnvelopeControl {
	readonly id: string;
	readonly kind: EnvelopeControlKind;
	readonly layer: 'first' | 'settings';
	readonly group: string;
	readonly weight?: 'equal';
	readonly required: boolean;
	/** The label comes from the pack; code labels are refused. */
	readonly locked: boolean;
	readonly scope: SessionScope;
	readonly viewRevision: string;
	/** Initial value; `unanswered` renders unchecked and leaves the gate closed. */
	readonly value?: boolean | 'unanswered';
	readonly disabled?: boolean;
	readonly lockReason?: EnvelopeLockReason;
	readonly parent?: string;
	readonly purposes?: readonly SessionPurpose[];
	readonly operation?: string;
	readonly vendor?: string | null;
	readonly requirement?: SessionRequirement;
	readonly activity?: SessionActivity;
	readonly actor?: SessionActor;
	readonly grants?: {
		readonly operations: readonly string[];
		readonly purposes: readonly SessionPurpose[];
	};
	readonly refuses?: {
		readonly operations: readonly string[];
		readonly purposes: readonly SessionPurpose[];
	};
	readonly rights?: readonly string[];
	readonly exercised?: readonly string[];
	readonly titles?: Readonly<Record<string, string>>;
	readonly icon?: 'ca-privacy-options';
	readonly alternativeGroup?: string;
	readonly notice?: { readonly id: string; readonly version: string };
}

/** What a UI must offer for the current view (impl/sdk.md §4.1). */
export interface Envelope {
	readonly engine: string;
	readonly firstLayer: FirstLayer;
	/**
	 * The site's container (project `presentation`), never changed by the
	 * first layer. The stock native screens are modal: a centred Card shows
	 * as a centred prompt, every other container as a sheet over the app.
	 */
	readonly container: PolicyContainer;
	readonly edgeStyle: (typeof POLICY_EDGE_STYLES)[number];
	readonly blocking: boolean;
	readonly rejectOnFirstLayer: boolean;
	readonly equalProminence: boolean;
	readonly onClose: 'nothing' | 'refuse';
	readonly onContinue: 'nothing' | 'refuse';
	/** Semantic order inside each group is preserved. */
	readonly controls: readonly EnvelopeControl[];
	readonly languages: {
		readonly default: string | null;
		readonly offer: readonly string[];
	};
	readonly notices: readonly string[];
	readonly hash: string;
}

/**
 * The session's state mirror, in the engine's form: the server's state plus
 * the acts not yet acknowledged. Instants are ISO 8601 strings.
 */
export interface SessionMirror {
	readonly seq: number;
	readonly revisions: Readonly<Record<SessionScope, string>>;
	readonly grants: readonly object[];
	readonly refusals: readonly object[];
	readonly rights: readonly object[];
	readonly objections: readonly object[];
	readonly signals: readonly object[];
	readonly pendingOptBackIns: readonly object[];
	readonly acknowledgements: readonly {
		readonly notice: string;
		readonly version: string;
		readonly scope: SessionScope;
		readonly at: string;
	}[];
}

/** Record v4 (impl/sdk.md §3.8): the stored decisions, mirror and hashes. */
export interface RecordV4 {
	readonly v: 4;
	readonly revision: string;
	readonly context: {
		readonly artifact: string;
		readonly policy: string;
		readonly release: string;
		readonly config: string;
		readonly issuedAt: string;
		readonly ageBounds: readonly number[];
	} | null;
	/** Keyed `${target}|${purpose}|${activity or ''}|${actor}|${scope}`. */
	readonly decisions: Readonly<
		Record<
			string,
			{
				readonly value: boolean;
				readonly at: string;
				readonly requestId: string;
				readonly status: 'pending' | 'effective' | 'ineffective' | 'legacy';
				readonly legacyUntil?: string;
				readonly receipt?: string;
			}
		>
	>;
	/** The last server state (`/state` or a command response). */
	readonly server: object | null;
	readonly deliveries: Readonly<
		Record<string, { readonly version: string; readonly at: string }>
	>;
	readonly signals: Readonly<Record<string, object>>;
	readonly hashes: {
		readonly envelope: string | null;
		readonly templateSet: string | null;
	};
}

/** One gate as the session last computed it. */
export interface NativeSessionGate {
	readonly open: boolean;
	/** The earliest instant the answer can change without a new act. */
	readonly nextChangeAt: string | null;
	/** Gate reason kinds, for diagnostics. */
	readonly reasons: readonly string[];
}

/**
 * What JavaScript hands the native core after every session change, through
 * `setSessionGateState(json)`, so the native pre-JS gate can answer before
 * JavaScript starts on the next launch.
 *
 * `policy`, `state`, `delivered`, `scope` and `semantics` are exactly the
 * engine's `GateInput` without `at`: a native port of `gate` evaluates them
 * at its own clock plus `clockOffsetMs`, then applies `hold` as JavaScript
 * does. `gates` is what JavaScript computed at `writtenAt`; a reader without
 * the port may trust `open` only while `nextChangeAt` has not passed. Before
 * any policy (`policy: null`) every gate reads closed.
 */
export interface NativeSessionGateState {
	readonly v: 1;
	readonly contract: 2;
	readonly status: SessionStatus;
	/** Server clock minus device clock, in milliseconds. */
	readonly clockOffsetMs: number;
	/** Server-clock instant the state was computed at. */
	readonly writtenAt: string;
	readonly subjectId: string;
	readonly policy: ClientPolicy | null;
	readonly record: RecordV4;
	readonly state: SessionMirror;
	readonly delivered: {
		readonly notices: Readonly<Record<string, string>>;
		readonly objectionRoutes: readonly string[];
	};
	readonly scope: SessionScope;
	readonly semantics: readonly string[];
	/**
	 * What closes gates the input would open: `age`, every gate (an age
	 * change is being read); `failed`, every gate of an operation with a
	 * constraint that is not `exempt` (`/init` failed); `null`, none (an
	 * ordinary refresh keeps the last policy's gates).
	 */
	readonly hold: 'age' | 'failed' | null;
	readonly gates: Readonly<Record<string, NativeSessionGate>>;
}

/** Where a native screen shows a contract-2 control. */
export const NATIVE_SESSION_SURFACES = [
	'first-layer',
	'settings',
	'persistent-links',
] as const;

/** A native contract-2 surface: the first layer, settings, or the persistent links. */
export type NativeSessionSurface = (typeof NATIVE_SESSION_SURFACES)[number];

/** One control's words as the stock screens show it. */
export interface NativeSessionControlText {
	/** The session's wording, or the package copy where it has none. */
	readonly label: string;
	/** A switch row's description; empty for every other kind. */
	readonly description: string;
	/**
	 * A locked control without the pack's wording. The stock screens render
	 * nothing pressable for it, and its surface takes no delivery credit.
	 */
	readonly missing: boolean;
	/**
	 * The settings link carrying a notice: the notice's other
	 * `settingsLink.*` words, shown under its label, in slot order. Empty for
	 * every other control.
	 */
	readonly lines: readonly string[];
}

/** One right of a right link, as the stock screens show it. */
export interface NativeSessionRight {
	/** The pack's locked title in the session's language. */
	readonly title: string;
	readonly icon: 'ca-privacy-options' | null;
	/** Placed as a persistent link, so it stays once the first layer is gone. */
	readonly persistent: boolean;
	/** An active signal (GPC) exercises it, so no stock screen lifts it. */
	readonly held: boolean;
}

/**
 * What JavaScript hands the native screens under contract 2, through
 * `showSessionScreen(json)`, when it presents them and after every session
 * change while they are up. The session in JavaScript stays the only place
 * that records acts: native renders `envelope.controls` by kind with these
 * words and sends every press, switch, save, dismissal and delivery back as
 * a `NativeSessionIntent`.
 */
export interface NativeSessionScreen {
	readonly v: 1;
	/**
	 * `settings` when settings were asked for; otherwise native shows the
	 * first layer the envelope owes, or the persistent links once it is gone.
	 */
	readonly show: 'first-layer' | 'settings';
	/**
	 * Names what this screen shows (the session's `capture()` with the first
	 * layer drawn); native sends it back with each intent, so a press, a
	 * staged switch and the save carry the view they were made in.
	 */
	readonly view: string;
	/** The revision of `envelope`; native sends it back with each intent. */
	readonly viewRevision: string;
	readonly envelope: Envelope;
	/**
	 * The first layer on screen: the envelope's while the session owes one,
	 * and a notice layer whose notice was delivered until the person acts on
	 * it. `null` when none shows, or Close put it away; the persistent links
	 * show instead.
	 */
	readonly layer: Envelope | null;
	readonly wording: {
		readonly language: string;
		/** By control id. */
		readonly controls: Readonly<Record<string, NativeSessionControlText>>;
		/**
		 * Every named slot the stock screens render, by slot id
		 * (`firstLayer.title`, `control.save`, `dialog.title`, …), from the
		 * pack's wording; empty when the pack lacks one.
		 */
		readonly strings: Readonly<Record<string, string>>;
	};
	/** By right id. */
	readonly rights: Readonly<Record<string, NativeSessionRight>>;
	/** The draft's edits, by control id; a switch not listed shows its envelope value. */
	readonly staged: Readonly<Record<string, boolean>>;
	/**
	 * The session's two-step lifts waiting for `confirm(requestId)`. One
	 * leaves the list when the session's window closes (`expiresAt`, on the
	 * session clock), and native shows its confirmation while it is listed.
	 */
	readonly lifts: readonly {
		readonly requestId: string;
		readonly control: string;
		readonly right: string;
		readonly expiresAt: string;
	}[];
	readonly privacyPolicyUrl: string | null;
	/**
	 * How the screens draw the first layer and the notice: the provider's
	 * `presentation`. Absent when the app set none, and the Expo theme's, or
	 * the full page, stands.
	 */
	readonly presentation?: NativePresentation;
	/** The policy's fallback look; absent when it sets none. */
	readonly appearance?: PolicyAppearance;
	/**
	 * The backend's `branding` for this session's provider tag; absent when it sent none. The
	 * native screens prefer it to the native core's snapshot, which may be another session's.
	 */
	readonly branding?: 'c15t' | 'consent' | 'inth' | 'none';
}
