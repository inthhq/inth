import type {
	AdTechProvider,
	ConsentJourneyScope,
	InitOutput,
	GlobalVendorList,
	LocationResponse,
	NonIABVendor,
	OptOutDeviceRow,
	OptOutHolder,
	OptOutMethod,
	OptOutRecord,
	OptOutRight,
	PolicyResolution,
	PolicyScopeMode,
	ResolvedPolicyRule,
	ScriptRegistryWire,
	TranslationsResponse,
	UserConsent,
	Vendor,
} from '@inth/sdk-schema/types';
import type { Translations } from '@inth/sdk-translations';

import type {
	ConsentSubject,
	EvaluationPolicy,
	ExplicitChoice,
	NoticeDismissal,
	OptionalConsentCategory,
	PromptReason,
	PromptRequirement,
	RestrictionReason,
} from './consent-record/types';
/**
 * Kernel public types.
 *
 * These are the only types consumers see. Internal implementation types
 * (listener sets, pending writes, timers, the staged draft) stay
 * un-exported.
 *
 * The consent model has one explicit-choice record and one derived
 * effective-permission map. They are different facts: only accept, reject
 * and save create a choice; permissions are derived from that choice, the
 * active policy, expiry, scope and privacy signals. Draft values never
 * establish processing permissions.
 */
import type { AllConsentNames } from './consent/consent-types';
import type { AccountConsentLayer } from './kernel/account-layer';
import type { StorageConfig } from './libs/cookie/cookie.model';
import type {
	ConsentExperiment,
	ExperimentAssignment,
	ExperimentGate,
} from './libs/experiment';
import type { HasCondition } from './libs/has';
import type { VendorDetails } from './libs/script-loader/script.model';
import type { IABVendorGateCheck } from './modules/gate-key';
import type { PublisherRestriction } from './options/iab-tcf-options.model';
import type { RecordIssue } from './session/legacy-read/record-validation.model';
import type { VendorChoice } from './session/legacy-read/types';
import type { SessionView } from './session/view';

// Re-export schema types that consumers need so they don't have to
// import from @inth/sdk/schema directly for routine work.
export type {
	AdTechProvider,
	GlobalVendorList,
	LocationResponse,
	NonIABVendor,
	OptOutDeviceRow,
	OptOutHolder,
	OptOutMethod,
	OptOutRecord,
	OptOutRight,
	PolicyResolution,
	PolicyScopeMode,
	ResolvedPolicyRule,
	TranslationsResponse,
	UserConsent,
	Vendor,
};

export type {
	ConsentSubject,
	EvaluationPolicy,
	ExplicitChoice,
	NoticeDismissal,
	OptionalConsentCategory,
	PromptReason,
	PromptRequirement,
	RecordIssue,
	RestrictionReason,
};

/**
 * Brand palette served by `/v1/consent/init` (or chosen offline). Drives default
 * UI theme but has no effect on consent semantics. `none` hides the
 * "Consent by" tag.
 */
export type KernelBranding = 'c15t' | 'consent' | 'inth' | 'none';

export { DEFAULT_BRANDING } from '@inth/sdk-schema/types';

/**
 * Who runs the backend that served `/v1/consent/init`, as the backend reports
 * it. Not verified, and independent of branding.
 */
export type KernelHosting = 'inth' | 'self-hosted';

/**
 * Permission model the runtime enforces, derived from the effective policy
 * rule and IAB enablement.
 * - `opt-in`  — optional categories are denied until a valid explicit grant
 * - `opt-out` — optional categories are allowed until denied
 * - `iab`     — an IAB rule with the IAB module enabled
 * - `policies` — contract 2: gates come from the resolved policy
 *
 * The kernel always resolves a model because every non-matched resolution uses the
 * safe opt-in fallback rule.
 */
export type KernelModel = 'opt-in' | 'opt-out' | 'iab' | 'none' | 'policies';

/** Signals the visitor's browser sends (contract 2: GPC only). */
export interface SignalObservations {
	readonly gpc: boolean;
}

/** The site's age input (impl/sdk.md §3.3): a range in whole years, or `'unknown'`. */
export type SiteAge =
	| 'unknown'
	| { readonly atLeast?: number; readonly below?: number };

/** What the first layer owes; the values of `promptRequirement.kind`. */
export type FirstLayer = 'none' | 'notice' | 'choice';

/**
 * One contract-2 gate as every snapshot types it. These snapshot fields
 * are structural, so the `@inth/sdk` declarations name no engine package;
 * `SessionSnapshot` from `@inth/sdk-core/session` types them in full.
 */
export interface SnapshotGate {
	readonly open: boolean;
	readonly reasons: readonly Readonly<{ kind: string }>[];
	/** ISO instant the outcome can change without a new act. */
	readonly nextChangeAt: string | null;
}

/** JSON-serializable value safe across RSC and TanStack Start server-function boundaries. */
export type FirstPaintJson =
	| string
	| number
	| boolean
	| null
	| readonly FirstPaintJson[]
	| { readonly [key: string]: FirstPaintJson | undefined };

/**
 * Serializable Notice at Collection link projection carried on
 * {@link FirstPaintPrivacyChoicesLink} so deferred roots match SSR.
 */
export interface FirstPaintNoticeAtCollection {
	readonly control: string;
	readonly href: string;
	readonly label: string;
	readonly lang?: string;
}

/**
 * Serializable signal-status projection (e.g. "Opt-Out Request Honored")
 * carried on {@link FirstPaintPrivacyChoicesLink} so deferred roots match SSR.
 */
export interface FirstPaintSignalStatus {
	readonly control: string;
	readonly label: string;
	readonly lang?: string;
}

/**
 * Minimal projection of `PrivacyChoicesLink` derived from a server first paint
 * so deferred roots hydrate the link in place before the engine attaches.
 */
export interface FirstPaintPrivacyChoicesLink {
	/**
	 * True when the policy carries a Notice at Collection or signal-status
	 * control without any privacy-choices button controls (notice-only policy).
	 */
	readonly hidden?: boolean;
	readonly icon: boolean;
	readonly label: string;
	/**
	 * The right-link control the label names. A press on the link before
	 * the engine loads exercises it, as the persistent link does.
	 */
	readonly right?: string;
	/** The status the link shows beside it when the visitor already exercised `right`. */
	readonly status?: string;
	/** Notice at Collection link when the policy asks for one. */
	readonly noticeAtCollection?: FirstPaintNoticeAtCollection;
	/** Signal status line (such as GPC) when the policy asks for one. */
	readonly signalStatus?: FirstPaintSignalStatus;
}

/**
 * A server render's `/init` answer and the query it answered. The view is
 * typed as plain JSON so the state that carries it stays serializable for
 * every framework; it is the `V2View` the render's transport returned. The
 * query has the shape of `V3InitQuery`, kept local so this model loads no
 * session or schema modules.
 */
export interface ServerInit {
	readonly query: Readonly<{ b?: string; age?: string; lang?: string }>;
	readonly view: FirstPaintJson;
}

/**
 * Serializable surface data a server first paint carries so a framework
 * can project the envelope without waiting for the browser's `/init`.
 */
export interface FirstPaintSurfaceData {
	readonly envelope: FirstPaintJson;
	readonly view: {
		readonly policy: {
			readonly adapters?: readonly FirstPaintJson[];
			readonly appearance?: FirstPaintJson;
			readonly hash?: string;
			readonly notices: readonly FirstPaintJson[];
			readonly settings?: Readonly<Record<string, FirstPaintJson | undefined>>;
			readonly rights?: readonly FirstPaintJson[];
		};
		readonly wording: FirstPaintJson;
		readonly legalLinks: Readonly<Record<string, string>>;
		readonly services?: readonly FirstPaintJson[];
	} | null;
}

/**
 * A server render's contract-2 first paint as the page payload carries it
 * (impl/sdk.md §2.2, §2.5 rule 2); structural, like {@link SnapshotGate}.
 */
export interface FirstPaintPayload {
	readonly contract: 2;
	readonly firstLayer: FirstLayer;
	/** Operation keys whose server gate is open. */
	readonly open: readonly string[];
	/**
	 * Non-authoritative operation keys claimed open by an unsigned record v4
	 * cookie beyond `open`. Never grants consent, opens gates, or server-starts
	 * scripts; used strictly to schedule first-party engine and script-loader
	 * preloads for returning visitors.
	 */
	readonly claimedOpen?: readonly string[];
	/** The earliest instant an open gate can close without an act. */
	readonly nextChangeAt: string | null;
	/** Operation keys accept-all and reject-all leave open, for a tap before the engine loads. */
	readonly instantOutcomes: Readonly<
		Record<'accept-all' | 'reject-all', readonly string[]>
	>;
	/** Every operation the policy declares, so a declaration finds its gate key. */
	readonly operations: readonly string[];
	/** `/init`'s code registration (`'known'`, `'unknown'` or `'none'`). */
	readonly registration?: 'known' | 'unknown' | 'none';
	/** The record v4 cookie the render read; a later value means the browser holds newer acts. */
	readonly cookie: { readonly name: string; readonly value: string | null };
	/** Whether the page request carried `Sec-GPC`. */
	readonly gpc: boolean;
	/** The property resolved for this request, matching the browser session. */
	readonly property?: string | null;
	/**
	 * Experiment arm resolved on the server for first paint, `null` when an
	 * SSR arm was excluded by the visitor's policy, or `undefined` when no
	 * arm ran on SSR.
	 */
	readonly experiment?: { readonly id: string; readonly arm: string } | null;
	/** Serializable envelope and view for server/hydration surface rendering. */
	readonly surface?: FirstPaintSurfaceData;
	/** Canonical consent-choice purposes the server resolved this first paint with. */
	readonly choicePurposes?: readonly AllConsentNames[];
	/** Projected `PrivacyChoicesLink` state for deferred SSR hydration, when the policy exposes controls. */
	readonly privacyChoicesLink?: FirstPaintPrivacyChoicesLink;
	/** Script registry sources carried by `/init` or the manifest, when present. */
	readonly scriptRegistry?: Readonly<ScriptRegistryWire> | null;
	/**
	 * The `/init` answer the render resolved with and the query it asked.
	 * The browser session answers its first `/init` from it when its own
	 * query matches, instead of asking the backend again.
	 */
	readonly init?: ServerInit;
	/** Server-resolved branding carried by `/init` or the manifest, when present. */
	readonly branding?: KernelBranding;
}

declare const VERIFIED_STATE: unique symbol;

/**
 * A visitor's `State` a server read from the backend's `/v1/consent/state`
 * with the subject's credentials (`readVerifiedState` from
 * `@inth/sdk-core/session`). Only that function makes one; structural, like
 * {@link SnapshotGate}.
 */
export interface VerifiedState {
	readonly [VERIFIED_STATE]: true;
}

/** What the site knows of the visitor's age (impl/sdk.md §3.3): a range in whole years, or `'unknown'`. */
export type FirstPaintAge =
	| 'unknown'
	| { readonly atLeast?: number; readonly below?: number };

/** The visitor inputs a server render resolves its contract-2 first paint with. */
export interface FirstPaintInput {
	/** Sent as `/init`'s `age`; `'unknown'` when omitted. Never a birth date. */
	readonly age?: FirstPaintAge;
	/** Configured or inferred consent categories the site uses on this render. */
	readonly consentCategories?: readonly AllConsentNames[];
	/** Network blocker rules whose categories count on this render. */
	readonly networkBlocker?:
		| false
		| {
				readonly rules?: readonly {
					readonly category?: unknown;
					readonly purpose?: AllConsentNames;
				}[];
		  }
		| null;
	/** Explicit property override; wins over the host / shared cookie domain rule. */
	readonly property?: string | null;
	/** Hex part of the build's `code-registration:` digest, sent as `/init`'s `b`. */
	readonly registration?: string;
	/** Gated scripts whose categories count on this render. */
	readonly scripts?: readonly {
		readonly category?: unknown;
		readonly consentCategories?: readonly AllConsentNames[];
		readonly purpose?: AllConsentNames;
	}[];
	/** The only source of grants at first paint; without it no gate opens on a grant. */
	readonly state?: VerifiedState;
	/** Declared vendors whose categories count on this render. */
	readonly vendors?: readonly {
		readonly category?: unknown;
	}[];
}

/** What a server render hands a contract-2 first-paint resolver. */
export interface FirstPaintRequest extends FirstPaintInput {
	/** @internal */
	readonly sdkPackage?: string;
	/** @internal */
	readonly sdkMode?: 'hosted' | 'manifest' | 'proxy';
	/** The backend's base URL; empty for a route the render answers in-process. */
	readonly backendURL: string;
	readonly fetch: (
		url: string,
		init?: {
			method?: string;
			headers?: Record<string, string>;
			body?: string;
			keepalive?: boolean;
			credentials?: 'omit' | 'include' | 'same-origin';
		}
	) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
	/** Headers for `/init`: language, place and forwarding; never the cookie or a signal. */
	readonly headers: Readonly<Record<string, string>>;
	/** Page hostname (without port), used to resolve the shared cookie domain property. */
	readonly hostname?: string;
	/** The domain `crossSubdomain` shares for a host; see `FirstPaintOptions.rootDomainOf`. */
	readonly rootDomainOf?: (hostname: string) => string;
	/** Reads the page request's headers, the cookie included. */
	readonly request: { get: (name: string) => string | null };
	readonly language?: string;
	readonly now?: number;
	/** Shared cookie domain override, matching `ConsentSessionOptions.sharedProperty`. */
	readonly sharedProperty?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) matching the browser. */
	readonly storageConfig?: StorageConfig;
	/** Server-resolved banner experiment (with `arm` set) for first paint. */
	readonly experiment?: ConsentExperiment;
	/**
	 * Manifest mode: read the visitor's row from the contract-2 manifest
	 * table (impl/sdk.md §3.10) before relaying `/init`. `territory` is the
	 * CDN's place, or `null` when the server request carried no geo headers
	 * (resolving the `*fallback` row); omitting it (`undefined`) answers only
	 * when every territory gets the same row. `snapshot` supplies a build-time
	 * manifest so the server does not fetch `/v1/consent/manifest`.
	 */
	readonly manifest?: {
		/** Adapter-selected headers for the table, separate from the visitor's /init headers. */
		readonly headers?: Readonly<Record<string, string>>;
		readonly manifestUrl?: string;
		readonly snapshot?: unknown;
		readonly territory?: string | null;
	};
}

/**
 * Relays a contract-2 `/init` and computes the first paint.
 * `firstPaintForRequest` from `@inth/sdk-core/session` is one.
 */
export type FirstPaintResolver = (
	request: FirstPaintRequest
) => Promise<FirstPaintPayload>;

/** One resolved adapter entry on a contract-2 policy. */
export interface SnapshotAdapter {
	readonly kind: string;
	readonly version: string;
	readonly options?: Readonly<Record<string, unknown>>;
}

/** Structural colour palette carried on a snapshot's resolved policy appearance. */
export interface SnapshotPolicyPalette {
	readonly border: string;
	readonly button: string;
	readonly surface: string;
	readonly text: string;
	readonly textMuted: string;
}

/** Structural appearance carried on a snapshot's resolved policy. */
export interface SnapshotPolicyAppearance {
	readonly buttonRadius?: number;
	readonly buttonStyle?: 'filled' | 'outlined' | 'ghost';
	readonly dark?: SnapshotPolicyPalette;
	readonly emphasis?: 'equal' | 'accept';
	readonly footer?: 'divided' | 'seamless';
	readonly footerIcon?: 'ca-privacy-options' | 'choicemark';
	readonly light?: SnapshotPolicyPalette;
	readonly radius?: number;
}

/** The contract-2 policy as every snapshot types it; see {@link SnapshotGate}. */
export interface SnapshotPolicy {
	/** The engine semantics the policy was resolved with (`e<n>`). */
	readonly engine: string;
	readonly adapters?: readonly SnapshotAdapter[];
	/** Fallback visual tokens from the resolved policy, when any. */
	readonly appearance?: SnapshotPolicyAppearance;
	/** Policy settings surfaced for storage-duration disclosure before live IAB sync. */
	readonly settings?: {
		readonly consentMax?: readonly string[];
	};
	readonly operations: readonly {
		readonly key: string;
		readonly service: string | null;
		/** The purposes it serves: its resolved purpose, then any `alsoServes`. */
		readonly purposes: readonly string[];
	}[];
}

export type { SessionView };

/**
 * Consent model alias used by UI adapters.
 */
export type Model = KernelModel;

/**
 * Which UI surface the adapter should render, if any. Derived from the
 * prompt requirement; adapters may set
 * it to open or close a surface.
 */
export type KernelActiveUI = 'none' | 'banner' | 'dialog' | null;

/**
 * Surface a save is attributed to. Defaults to the snapshot's `activeUI`;
 * a host passes `'widget'` for an inline preference center that is not a
 * kernel-managed surface.
 */
export type SaveUISource = KernelActiveUI | 'widget';

/**
 * Who made a recorded choice, when it was not the visitor's own press.
 * `'agent'`: software acting for the visitor, such as an AI agent, made it.
 * Records carry it as `metadata.actor`; a visitor's own choice carries none.
 */
export type ConsentActor = 'agent';

/** Prompt surfaces whose first appearance the kernel timestamps. */
export type PromptSurface = 'banner' | 'dialog';

/**
 * Active UI surface once the kernel has resolved (never `null`).
 */
export type ActiveUI = 'none' | 'banner' | 'dialog';

/**
 * Boolean map over every category. On the snapshot this is the
 * effective-permission map gates consume.
 */
export type ConsentState = Record<AllConsentNames, boolean>;

/**
 * Geographic + language + GPC overrides that affect policy evaluation.
 * `gpc` is the test/developer override; the detected browser signal is
 * carried separately in {@link KernelPrivacySignals}.
 */
export interface KernelOverrides {
	country?: string;
	region?: string;
	language?: string;
	gpc?: boolean;
}

/**
 * Privacy signals the kernel knows about.
 */
export interface KernelPrivacySignals {
	readonly gpc: {
		/**
		 * Detected user-agent signal: `navigator.globalPrivacyControl === true`
		 * in the browser or `Sec-GPC: 1` on the request.
		 */
		readonly detected: boolean;
		/** Explicit override from {@link KernelOverrides.gpc}, if any. */
		readonly override: boolean | undefined;
		/** Signal the evaluator honors: the override when set, else detection. */
		readonly active: boolean;
	};
}

/**
 * User identification attached to consent records.
 * External ID only — no PII beyond what the consumer opts in.
 */
export interface KernelUser {
	externalId: string;
	externalIdType?: string;
	identityProvider?: string;
	/**
	 * Signed proof of `externalId`, minted by your server with
	 * `users.createIdentityToken` from `@inth/node`. The backend counts the
	 * link in reads by external id only when it verifies. Short-lived: pass a
	 * fresh one on each page load rather than storing it.
	 *
	 * A `user` passed at creation travels only with saves, and a save links
	 * only a subject it creates. Call `identify()` to link a subject that
	 * already exists.
	 */
	identityToken?: string;
	properties?: Record<string, string | number | boolean>;
}

/**
 * Translation bundle carried on the snapshot. Matches the `translations`
 * field of the `/v1/consent/init` response — a single resolved language + payload.
 */
export interface KernelTranslations {
	language: string;
	translations: TranslationsResponse;
}

/**
 * IAB TCF state, populated when the `/v1/consent/init` response carries a GVL and
 * the kernel is running in `model === 'iab'`. Mutations go through
 * `kernel.set.iab(patch)` — the IAB module is the primary writer. TC
 * authority (validity, expiry) is owned by the IAB module; the kernel never
 * derives category authority from it.
 */
export interface KernelIABAuthority {
	/** Validated TC string from an explicit IAB confirmation or stored receipt. */
	tcString: string;
	/** Original confirmation clock, never renewed by hydration. */
	confirmedAt: number;
	/** Absolute validity deadline in epoch milliseconds. */
	expiresAt: number;
	/** Existing choice-v1 fingerprint of the policy at confirmation. */
	choiceFingerprint: string;
	vendorConsents: Record<string, boolean>;
	vendorLegitimateInterests: Record<string, boolean>;
	purposeConsents: Record<number, boolean>;
	purposeLegitimateInterests: Record<number, boolean>;
	specialFeatureOptIns: Record<number, boolean>;
	/**
	 * Publisher restrictions decoded from `tcString`. IAB gates apply them to
	 * the target's `vendorId`. Absent means none.
	 */
	publisherRestrictions?: PublisherRestriction[];
	/**
	 * Google ad tech provider switches at confirmation, keyed by provider ID.
	 * Holds one entry for each provider shown to the visitor. Absent when
	 * Additional Consent is not configured.
	 */
	adTechProviderConsents?: Record<string, boolean>;
	/**
	 * Google Additional Consent (ACv2) string published beside `tcString`,
	 * such as `2~1.10~dv.2.3.4`. Absent when no provider was shown.
	 */
	addtlConsent?: string;
}

export interface KernelIABState {
	/** Confirmed authority installed by the IAB addon after TC validation. */
	authority: KernelIABAuthority | null;
	/** Whether IAB mode is active. False even when fields are populated
	 * if the consumer has explicitly disabled IAB. */
	enabled: boolean;
	/** Global Vendor List (IAB-registered vendors + purposes). */
	gvl: GlobalVendorList | null;
	/** Public list deferred until the IAB runtime needs it. */
	gvlReference?: InitOutput['gvlReference'];
	/** Non-IAB vendors declared by the publisher. */
	customVendors: NonIABVendor[];
	/**
	 * Google ad tech providers the preference center discloses for
	 * Additional Consent: the configured IDs Google currently lists.
	 */
	adTechProviders?: AdTechProvider[];
	/** Per-provider consent switches (provider ID → boolean). */
	adTechProviderConsents?: Record<string, boolean>;
	/** CMP ID registered with IAB Europe. */
	cmpId: number | null;
	/** Per-vendor consent (vendorId → boolean). */
	vendorConsents: Record<string, boolean>;
	vendorLegitimateInterests: Record<string, boolean>;
	/** Per-purpose consent (purposeId 1–11 → boolean). */
	purposeConsents: Record<number, boolean>;
	purposeLegitimateInterests: Record<number, boolean>;
	/** Special features (1 = geolocation, 2 = device ID). */
	specialFeatureOptIns: Record<number, boolean>;
	/** Latest TC string, set after `save()` encodes one. */
	tcString: string | null;
	/**
	 * The visitor has to be asked again: what they agreed to no longer
	 * stands, because the publisher restrictions changed since. The stored TC
	 * string is withdrawn until they save. An IAB UI treats this as an owed
	 * first-layer choice, though the session itself owes none.
	 */
	askAgain?: boolean;
	/**
	 * Publisher restrictions configured on the CMP. Preference UIs list each
	 * vendor under the legal basis these leave it. Gates enforce the ones in
	 * the confirmed `authority`, not these.
	 */
	publisherRestrictions?: PublisherRestriction[];
	/**
	 * Whole days rounded up from the active policy's `consentMax`, or
	 * `undefined` when the policy sets no maximum consent duration.
	 */
	consentMaxDays?: number;
}

/**
 * Where a declared vendor came from. Presentation fields follow
 * `config` over `manifest` over `script`; a `script` source has the slug,
 * the owning integration's category and whatever `vendorDetails` the
 * integration carries.
 */
export type VendorSource = 'config' | 'manifest' | 'script';

/**
 * A vendor after merging every declaration source. `presentable` is
 * `true` when the vendor carries a name and a privacy policy URL, which
 * is what a preference surface needs to list it.
 */
export type ResolvedVendor = Pick<Vendor, 'id' | 'category'> &
	Partial<Omit<Vendor, 'id' | 'category'>> & {
		source: VendorSource;
		presentable: boolean;
		/**
		 * Condition of the scripts or rules that also name this slug, kept on a
		 * declared entry so a later list that drops the vendor leaves a
		 * script-sourced fallback instead of nothing.
		 */
		ownerCategory?: HasCondition<AllConsentNames>;
		/**
		 * `vendorDetails` of those scripts, kept beside `ownerCategory` so the
		 * script-sourced fallback is still listed by name.
		 */
		ownerDetails?: VendorDetails;
		/**
		 * The lower-priority declaration this entry replaced, kept so removing
		 * this entry's source restores it: a config entry remembers the backend
		 * copy of the same vendor.
		 */
		shadowed?: ResolvedVendor;
	};

/**
 * Vendor declarations the kernel knows about. Presentation data only:
 * declaring a vendor never grants or denies anything.
 */
export interface KernelVendorsState {
	readonly declared: readonly ResolvedVendor[];
	/** Version label of the declared list, for display and audit. */
	readonly listVersion: string | null;
}

export type { VendorChoice } from './session/legacy-read/types';

/**
 * Records a hydration boundary can apply without creating a choice.
 *
 * Semantics per key: omitted preserves the current value, an explicit
 * `null` (or empty array) clears it. Every record is validated against
 * `now` before anything is applied; an invalid input rejects the whole
 * call.
 */
/**
 * Effective opt-out answer returned by a transport or init response.
 * Carries the optional `device` row on `/v1` answers; the kernel strips
 * `device` before storing an {@link OptOutRecord} on the snapshot.
 */
export type OptOutAnswer = OptOutRecord & {
	device?: OptOutDeviceRow;
};

/**
 * Hydration records applied to a kernel at construction or via `hydrate()`.
 *
 * Semantics per key: omitted preserves the current value, an explicit
 * `null` (or empty array) clears it. Every record is validated against
 * `now` before anything is applied; an invalid input rejects the whole
 * call.
 */
export interface HydrationRecords {
	choice?: ExplicitChoice | null;
	subject?: ConsentSubject | null;
	noticeDismissal?: NoticeDismissal | null;
	/** Durable opt-out record. `null` clears it. */
	optOut?: OptOutAnswer | null;
	/**
	 * Whether this browser has already handed a GPC opt-out request to the save
	 * outbox for the hydrated opt-out record. Omitted or `false` means not yet
	 * reported.
	 */
	optOutGpcReported?: boolean;
	/**
	 * Local idempotency reference of the act that recorded the hydrated opt-out
	 * in this browser, or `null` when adopted from elsewhere.
	 */
	optOutReference?: string | null;
	/**
	 * Method of the opt-out act recorded in this browser (`'button'` or `'gpc'`),
	 * or `null` when adopted from elsewhere.
	 */
	optOutLocalAct?: 'button' | 'gpc' | null;
	/**
	 * Whether the hydrated opt-out record's `rights` were confirmed by a backend
	 * answer. Local fallback rights are not confirmation.
	 */
	optOutRightsConfirmed?: boolean;
	/** Vendors the subject turned off. `null` clears the denial list. */
	vendorChoice?: VendorChoice | null;
	/**
	 * Declared vendor IDs covered by `vendorChoice`, when known from storage.
	 * `null` clears the covered set.
	 */
	vendorDeclared?: readonly string[] | null;
	/**
	 * Per-vendor confirmation timestamps (`vendorId -> confirmedAt`) recorded in
	 * localStorage. `null` clears the per-vendor times map.
	 */
	vendorTimes?: Readonly<Record<string, number>> | null;
	/**
	 * Stored account consent layer, hydrated separately from browser records.
	 * Gated by `user.externalId`. `null` clears it.
	 */
	accountLayer?: AccountConsentLayer | null;
	/** Evaluation time in epoch milliseconds. Defaults to `Date.now()`. */
	now?: number;
}

/** Result of applying stored records to a kernel. */
export type HydrationResult =
	| { ok: true; changed: boolean }
	| { ok: false; issues: RecordIssue[] };

/**
 * The snapshot returned by `getSnapshot()` and passed to subscribers.
 * Frozen for cheap reference-equality checks; adapters can use `===` to
 * skip work. Derived fields keep their previous reference when their
 * value did not change.
 */
export interface ConsentSnapshot {
	// -- Policy contract -------------------------------------------------------
	// A contract-1 snapshot carries none of these: `contract` absent is 1.
	/** `2` when the kernel runs the policies session. */
	readonly contract?: 2;
	/** Contract 2: the policy `/init` resolved; `null` before init. */
	readonly policy?: Readonly<SnapshotPolicy> | null;
	/** Contract 2: the session's state mirror; `null` before init. */
	readonly session?: Readonly<SessionView> | null;
	/** Contract 2: what the first layer owes. Replaces `promptRequirement`. */
	readonly firstLayer?: FirstLayer;
	/** Contract 2: site and synthetic operation gates. */
	readonly gates?: ReadonlyMap<string, SnapshotGate>;
	/** Contract 2: replaces `privacySignals`. */
	readonly signals?: Readonly<SignalObservations>;
	/** Contract 2: `/init`'s wording; `null` before init. */
	readonly wording?: Readonly<object> | null;
	/** Contract 2: `/init`'s code registration; `null` before init. */
	readonly registration?: 'known' | 'unknown' | 'none' | null;
	/** Contract 2: services declared in code, with their purpose or category condition. */
	readonly codeServices?: Readonly<
		Record<string, HasCondition<AllConsentNames>>
	> | null;
	/**
	 * Contract 2: services the visitor switched off on this device before the
	 * site moved to policies, kept from the stored vendor list. It closes only
	 * a name the policy holds no gate for; `null` when none is kept.
	 */
	readonly refusedServices?: readonly string[] | null;
	/** Contract 2: TCF vendor check registered by the IAB module, or `null`. */
	readonly iabVendorCheck?: IABVendorGateCheck | null;

	/** Volatile external CMP authority, when configured. Never persisted as a receipt. */
	readonly externalPermissions?: Readonly<ConsentState>;
	/** Configured and discovered categories. Null uses the full policy scope. */
	readonly consentCategories: readonly AllConsentNames[] | null;
	// -- Consent model -------------------------------------------------------
	/** Latest explicit per-category receipts. Only accept, reject and save write it. */
	readonly explicitChoice: Readonly<ExplicitChoice> | null;
	/** Effective permissions for script, iframe, network and Consent Mode gates. */
	readonly effectivePermissions: Readonly<ConsentState>;
	/** Interaction the active policy still requires. */
	readonly promptRequirement: Readonly<PromptRequirement>;
	/** Local record that the current notice was dismissed. */
	readonly noticeDismissal: Readonly<NoticeDismissal> | null;
	/** Durable opt-out record, or `null` when the visitor has not opted out. */
	readonly optOut: Readonly<OptOutRecord> | null;
	/** Detected and overridden privacy signals. */
	readonly privacySignals: KernelPrivacySignals;
	/** Policy resolution outcome. `policy` is `null` for every non-matched status. */
	readonly resolution: Readonly<PolicyResolution>;
	/** Rule the evaluator uses: the matched rule or the safe opt-in fallback. */
	readonly policyRule: Readonly<ResolvedPolicyRule>;
	/** Categories restricted by a denial, strict scope, a live GPC signal or a durable opt-out. */
	readonly restrictions: Readonly<
		Partial<Record<OptionalConsentCategory, readonly RestrictionReason[]>>
	>;
	/** Earliest future time (epoch ms) that can change permissions or the prompt. */
	readonly nextDeadline: number | null;
	/** Subject identifiers, carried once. */
	readonly subject: Readonly<ConsentSubject> | null;
	/** Epoch milliseconds of the last evaluation. */
	readonly evaluatedAt: number;
	/** Validated policy projection the evaluator consumed. Devtools and gate-time re-evaluation only. */
	readonly evaluationPolicy: Readonly<EvaluationPolicy>;

	// -- Context -------------------------------------------------------------
	readonly overrides: Readonly<KernelOverrides>;
	readonly user: Readonly<KernelUser> | null;
	/** Monotonic revision, bumps on every mutation. */
	readonly revision: number;

	// -- Init-response derived state -----------------------------------------
	/** Geographic context reported by the backend. */
	readonly location: Readonly<LocationResponse> | null;
	/** Resolved translation bundle. */
	readonly translations: Readonly<KernelTranslations> | null;
	/** Branding identifier. {@link DEFAULT_BRANDING} until init names one. */
	readonly branding: KernelBranding;
	/**
	 * Who runs the backend, as `/v1/consent/init` reported it. `null` until init
	 * resolves, and for transports or older backends that do not say.
	 */
	readonly hosting: KernelHosting | null;
	/** Present while the project is an unclaimed temporary sandbox. */
	readonly unclaimed?: Readonly<{ expiresAt: string }> | null;
	/** Signed token for write-time consistency — sent back on save. */
	readonly policySnapshotToken: string | null;
	/**
	 * What the Inth script registry told init, such as where it serves each
	 * script (`sources`). Unchecked: the script loader checks each entry.
	 * `null` until init resolves, and for backends without a registry.
	 */
	readonly scriptRegistry: Readonly<ScriptRegistryWire> | null;

	// -- Derived from policy rule + iab.enabled -------------------------------
	/** Effective consent model. */
	readonly model: KernelModel;
	/** Which UI surface should render, if any. */
	readonly activeUI: KernelActiveUI;
	/**
	 * `true` while the policy in the snapshot is a placeholder awaiting the
	 * transport's init resolution. While provisional, `activeUI` stays
	 * `'none'`. A failed init also keeps the first layer hidden.
	 */
	readonly policyPending: boolean;
	/**
	 * `true` while a `userConsent` Promise is pending for the current user.
	 * While pending, optional `effectivePermissions` are `false`, `activeUI`
	 * stays `'none'`, and gates hold consent outcomes until settlement or timeout.
	 */
	readonly userConsentPending: boolean;
	/**
	 * `true` when an active account consent layer is applied for `user`.
	 * Present so instant-commit and deferred-boot checks always route through
	 * the kernel when an account layer is active.
	 */
	readonly hasAccountLayer?: boolean;
	/**
	 * Epoch milliseconds of the first time each prompt surface became
	 * visible in this kernel's lifetime, or `null` while it never has. The
	 * event bus does not replay `surface:shown` to late subscribers; read
	 * this to learn about an impression that happened before subscribing.
	 */
	readonly surfaceShownAt: Readonly<Record<PromptSurface, number | null>>;
	/**
	 * The presentation experiment arm this visitor runs, or `null` when no
	 * experiment is configured, the arm is not assigned yet, or the policy
	 * rejects it. Impressions and choices carry it once the banner has shown
	 * it in this page, and the backend saves it as `metadata.experiment`.
	 */
	readonly experiment: Readonly<ExperimentAssignment> | null;
	/**
	 * Built-in experiment assignment has not run yet. The prompt stays
	 * hidden until it has, so the visitor never sees the base banner swap
	 * for their arm.
	 */
	readonly experimentPending: boolean;

	// -- IAB passthrough (null when IAB not enabled) -------------------------
	readonly iab: Readonly<KernelIABState> | null;

	// -- Vendor-level consent outside IAB ------------------------------------
	/** Declared vendors, or `null` when none is declared. */
	readonly vendors: Readonly<KernelVendorsState> | null;
	/** Vendors the subject turned off, or `null` when none is denied. */
	readonly vendorChoice: Readonly<VendorChoice> | null;
}

/**
 * Configuration accepted by `createConsentKernel()`. Pure data — no
 * functions run at construction. A transport, if provided, is held as a
 * handle and only invoked when the corresponding command fires.
 */
export interface KernelConfig {
	/** External CMP authority. An empty object starts with optional categories denied. */
	initialExternalPermissions?: Partial<ConsentState>;
	/**
	 * Categories to offer alongside discovered categories, intersected with policy scope.
	 * Uses the full policy scope when neither source supplies categories.
	 */
	consentCategories?: readonly AllConsentNames[];
	/** Categories discovered before construction, including during SSR. */
	inferredConsentCategories?: readonly AllConsentNames[];
	/**
	 * Evaluation clock in epoch milliseconds. A server render passes the
	 * request time so the client can seed the same value and produce the same
	 * initial snapshot. Defaults to `initialRecords.now`, then `Date.now()`.
	 */
	now?: number;
	/** Validated stored records, usually read from the request cookie header. */
	initialRecords?: HydrationRecords;
	/** Policy resolution already computed by a producer or a server prefetch. */
	initialPolicyResolution?: PolicyResolution;
	/** A server render's contract-2 first paint; the server start gates on it alone. */
	initialFirstPaint?: FirstPaintPayload;
	/** Detected privacy signals (for example `Sec-GPC: 1` on the request). */
	initialPrivacySignals?: { gpc?: boolean };
	/**
	 * Seeds only the staged draft a no-input `save()` confirms. It
	 * never creates a choice or changes permissions.
	 */
	initialDraft?: Partial<ConsentState>;
	/** Initial geographic / language / GPC context. */
	initialOverrides?: KernelOverrides;
	/** Initial identified user, if known at construction. */
	initialUser?: KernelUser;
	/** Initial resolved cross-domain `userConsent` document, if known at construction. */
	initialUserConsent?: UserConsent | null;
	/**
	 * Marks `userConsent` as pending an in-flight Promise at construction.
	 * Holds optional permissions at `false` and suppresses prompt surfaces until
	 * cleared.
	 */
	initialUserConsentPending?: boolean;
	/** Presentation experiment arm already assigned (a host-resolved variant). */
	initialExperiment?: ExperimentAssignment;
	/**
	 * Hold the prompt until `set.experiment()` assigns the arm. Set for
	 * built-in assignment, which only runs in the browser.
	 */
	initialExperimentPending?: boolean;
	/** Explicit locale configured via `options.i18n?.locale`, if any. */
	i18nLocale?: string;
	/** Initial translation bundle (e.g. from prefetch). */
	initialTranslations?: KernelTranslations;
	/**
	 * Message overrides declared in code, keyed by language, usually the
	 * app's `i18n.messages`. The kernel applies the overrides for the active
	 * language over `initialTranslations` and over every init response, so a
	 * backend or manifest supplies the base copy and these keys win.
	 */
	translationOverrides?: Readonly<
		Record<string, Partial<Translations> | undefined>
	>;
	/** Initial location (e.g. from prefetch). */
	initialLocation?: LocationResponse;
	initialBranding?: KernelBranding;
	/** Initial backend hosting (e.g. from prefetch). */
	initialHosting?: KernelHosting;
	initialUnclaimed?: Readonly<{ expiresAt: string }> | null;
	/** Initial script registry data (e.g. from prefetch). */
	initialScriptRegistry?: ScriptRegistryWire;
	/**
	 * Marks the policy as pending transport initialization.
	 * Suppresses `activeUI` until init completes.
	 *
	 * `init()` marks the kernel live before `transport.init` resolves, so a
	 * kernel built without an initial policy resolution shows the fallback
	 * banner and records its impression (`surface:shown`) at once. Headless
	 * callers that wait for the transport's policy should pass `true` so no
	 * impression is recorded before the policy arrives.
	 */
	initialPolicyPending?: boolean;
	/**
	 * Retry policy for failed transport initialization. The first call is
	 * attempt 1. Defaults to 5 total attempts, a 1,000 ms base delay, and a
	 * 30,000 ms cap with exponential backoff and jitter. Set to `false` to
	 * disable background retries. A failure whose error has `status: 402`
	 * (payment required) is not retried.
	 */
	initRetry?:
		| {
				/** Total attempts including the initial call. Defaults to 5. */
				maxAttempts?: number;
				/** Initial backoff delay in milliseconds. Defaults to 1,000. */
				baseDelayMs?: number;
				/** Maximum backoff delay in milliseconds. Defaults to 30,000. */
				maxDelayMs?: number;
		  }
		| false;
	/** Initial policy decision. */

	initialPolicySnapshotToken?: string;
	/**
	 * Impressions a stand-in recorded before this kernel: the epoch
	 * milliseconds a surface it painted first became visible, such as an
	 * init script's banner. A stamped surface is not stamped again when the
	 * kernel goes live, and no `surface:shown` is emitted for it, since the
	 * stand-in announced that impression itself.
	 */
	initialSurfaceShownAt?: Partial<Record<PromptSurface, number | null>>;
	initialIab?: Partial<KernelIABState>;
	/** Vendors declared in code, already resolved. Presentation data only. */
	initialVendors?: KernelVendorsState;
	/**
	 * Transport that carries out async commands (init, save, identify).
	 * Optional — without a transport, commands run as no-ops and return
	 * minimal success results.
	 */
	transport?: KernelTransport;
}

/**
 * Context passed to `transport.init()`.
 */
export interface InitContext {
	overrides: Readonly<KernelOverrides>;
	user: Readonly<KernelUser> | null;
	/**
	 * The banner-experiment arm the visitor runs, set only while they have
	 * no stored choice. Transports send it with the request (`x-inth-experiment`)
	 * or put it on the session report, so the backend can count the visitors
	 * each arm's banner was owed to.
	 */
	experiment?: { id: string; arm: string };
	/**
	 * The consent journey this page load belongs to, set by the browser
	 * runtime. The hosted transport sends it as query parameters on
	 * `GET /v1/consent/init` (`journey`, `journeyScope`, `stored`) so the
	 * backend's session report can be linked to the save that follows.
	 */
	journey?: KernelJourney;
}

/**
 * A consent journey: a random id the browser runtime creates per page load
 * (or per tab), which links an init to the save that follows. Not the
 * subject id, and never written to a cookie.
 */
export interface KernelJourney {
	/** A random UUID. */
	readonly id: string;
	/** `page` lives for one page load; `tab` for the tab while a prompt is due. */
	readonly scope: ConsentJourneyScope;
	/** Whether a choice or notice dismissal was stored when the journey started. */
	readonly storedChoice: boolean;
}

/**
 * Response from `transport.init()`. Any field may be omitted; omitted
 * fields leave the current snapshot value alone.
 */
export interface InitResponse {
	/**
	 * `1` only on a contract-1 body that contract-2 `/init` returned. A
	 * contract-2 kernel hands over to the contract-1 kernel for no other
	 * answer: a v1 prefetch says nothing about the contract.
	 */
	contract?: 1;
	/** Geographic context the transport resolved (e.g. from IP lookup). */
	resolvedOverrides?: KernelOverrides;
	/** Detected privacy signals, for example from the `Sec-GPC` header. */
	resolvedPrivacySignals?: { gpc?: boolean };
	/**
	 * Raw `policyResolution` wire value. Read with the strict schema reader;
	 * anything the client cannot represent fails safely. Missing policy
	 * contracts fail with `invalid-payload`.
	 */
	policyResolution?: unknown;
	/** Server-mapped receipts, applied through the hydration boundary. */
	records?: HydrationRecords;
	/** Server-side subject ID, if the user already has one. */
	subjectId?: string;

	/** Geographic context reported by the transport (country + region). */
	location?: LocationResponse;
	/** Resolved translation bundle. */
	translations?: KernelTranslations;
	branding?: KernelBranding;
	/** Who runs the backend that answered. */
	hosting?: KernelHosting;
	/** Present when the backend is serving an unclaimed temporary sandbox project. */
	unclaimed?: Readonly<{ expiresAt: string }> | null;
	/** What the Inth script registry tells Inth, such as its `sources`. */
	scriptRegistry?: ScriptRegistryWire;
	/** Signed token for write-time consistency. Sent back on save. */
	policySnapshotToken?: string;

	/** Global Vendor List. `null` means the server disabled IAB for this request. */
	gvl?: GlobalVendorList | null;
	gvlReference?: InitOutput['gvlReference'];
	/** Non-IAB vendors configured on the backend. */
	customVendors?: NonIABVendor[];
	/** Google Additional Consent providers the backend resolved. */
	adTechProviders?: AdTechProvider[];
	/** CMP ID registered with IAB Europe. */
	cmpId?: number;
	/** Vendors the backend declares for vendor-level consent outside IAB. */
	vendors?: Vendor[];
	/** Version label of the backend's vendor list. */
	vendorListVersion?: string;
}

/** Categories one save confirmed, with the single captured action time. */
export interface ConfirmedCoverage {
	categories: Readonly<Partial<Record<OptionalConsentCategory, boolean>>>;
	/** Epoch milliseconds captured once, before any yield or network call. */
	actionAt: number;
}

/**
 * Payload passed to `transport.save()`. Built once per explicit action and
 * reused unchanged by a queued replay.
 */
export interface SavePayload {
	subjectId: string;
	/** UUID made once with the action and sent unchanged by every replay. */
	idempotencyKey: string;
	subject: Readonly<ConsentSubject>;
	/** Receipt snapshot for this action; superseded categories are omitted when delivery is narrowed. */
	choice: Readonly<ExplicitChoice>;
	/** Exactly the categories this action confirmed. */
	confirmed: ConfirmedCoverage;
	/**
	 * Effective permissions after the action. A replay narrowed to the
	 * categories no newer save covers holds denied for the rest: read
	 * `confirmed.categories` for what the action decided.
	 */
	consents: Readonly<ConsentState>;
	overrides: Readonly<KernelOverrides>;
	user: Readonly<KernelUser> | null;
	model: KernelModel;
	uiSource: SaveUISource;
	consentAction: 'all' | 'necessary' | 'custom';
	policySnapshotToken: string | null;
	/**
	 * Milliseconds between the first impression of the surface this save is
	 * attributed to and `confirmed.actionAt`. Absent when the surface is not
	 * a prompt surface or was never shown to this kernel.
	 */
	timeToDecisionMs?: number;
	/** The presentation experiment arm the visitor ran when acting, when any. */
	experiment?: ExperimentAssignment;
	/** Software made this choice for the visitor. Sent as `metadata.actor`. */
	actor?: ConsentActor;
	/**
	 * Software prepared this choice and the visitor confirmed it with their
	 * own press. Sent as `metadata.preparedBy`.
	 */
	preparedBy?: ConsentActor;
	/**
	 * Resolved policy inputs captured with the action. The backend
	 * recomputes them before accepting a choice; retries keep the
	 * original inputs even after a later initialization changes policy.
	 */
	decisionInputs?: {
		policyId: string | null;
		fingerprint?: string;
		country: string | null;
		region: string | null;
		language: string;
		gpc: boolean;
	};
	/**
	 * The consent journey of the page that made this save, added by the
	 * browser runtime when that page sends it. The hosted transport sends it
	 * as query parameters on `POST /v1/consent/records`. Never stored with a queued
	 * save, and a replay carries none.
	 */
	journey?: Pick<KernelJourney, 'id' | 'scope'>;
	/** TC string emitted by the IAB module; absent in non-IAB flows. */
	tcString?: string | null;
	/**
	 * Google Additional Consent string published with `tcString`. Present
	 * only when `tcString` is, since Google discards it alone.
	 */
	addtlConsent?: string;
	/** Equals `confirmed.actionAt`. Kept for backends that read one time. */
	givenAt?: number;
	/**
	 * Granted flag for every declared vendor after this action. Present only
	 * when vendors are declared; a narrowed replay drops it.
	 */
	vendorChoice?: {
		version: 1;
		confirmedAt: number;
		grants: Readonly<Record<string, boolean>>;
		/**
		 * The map holds only this action's decisions, not every vendor: an
		 * agent's refusal, or an approval of some vendors. It never replaces
		 * an older full map. Not sent to the backend, which keeps its earlier
		 * decision for a vendor the map omits.
		 *
		 * @internal
		 */
		partial?: true;
	};
}

/**
 * Payload passed to `transport.optOut()`. Built once per local opt-out act
 * and reused unchanged by a queued replay.
 */
export interface OptOutPayload {
	subjectId: string;
	/** UUID made once with the act and sent unchanged on every retry. */
	idempotencyKey: string;
	/** How the browser recorded this opt-out. */
	method: 'button' | 'gpc';
	/** Epoch milliseconds when the visitor acted. */
	givenAt: number;
	user: Readonly<KernelUser> | null;
	uiSource?: SaveUISource;
	metadata?: Readonly<Record<string, unknown>>;
	policyId?: string | null;
	country?: string | null;
	region?: string | null;
	language?: string;
	policySnapshotToken?: string | null;
}

/**
 * Payload passed to `transport.liftOptOut()`. Built once per lift act and
 * reused unchanged by a queued replay.
 */
export interface LiftOptOutPayload {
	subjectId: string;
	/** UUID made once with the act and sent unchanged on every retry. */
	idempotencyKey: string;
	/** Epoch milliseconds when the visitor acted. */
	givenAt: number;
	user: Readonly<KernelUser> | null;
	uiSource?: SaveUISource;
	policySnapshotToken?: string | null;
	/** Supported opt-out rights to lift, sent when lifting an account opt-out. */
	rights?: readonly OptOutRight[];
}

/** Result returned by `transport.optOut()`. */
export interface OptOutTransportResult {
	ok: boolean;
	subjectId?: string;
	/** Verified subject link confirmation returned by the backend, when present. */
	link?: { readonly stored?: boolean; readonly verifiedBy?: string };
	/** Authoritative effective opt-out returned by the backend, when valid. */
	optOut?: OptOutAnswer;
	/** `true` when the backend answered 404 (does not store opt-outs). */
	unsupported?: boolean;
}

/** Result returned by `transport.liftOptOut()`. */
export interface LiftOptOutTransportResult {
	ok: boolean;
	subjectId?: string;
	/**
	 * Authoritative remaining opt-out returned by the backend, or `null` when
	 * lifted completely. Omitted when the response carried no valid opt-out info.
	 */
	optOut?: OptOutAnswer | null;
	/** `true` when the backend answered 404 (does not store opt-outs). */
	unsupported?: boolean;
}

/**
 * Pluggable transport. Each method is optional — a partial transport is
 * valid. Missing methods make the corresponding command a no-op.
 */
/** How the kernel is sending a save. */
export interface SaveContext {
	/**
	 * `true` when the save was queued and is being sent again, possibly by a
	 * later page than the one that made it.
	 */
	replay?: boolean;
}

export interface KernelTransport {
	init?: (ctx: InitContext) => Promise<InitResponse>;
	save?: (payload: SavePayload, context?: SaveContext) => Promise<SaveResult>;
	/** Record a durable opt-out on the backend. */
	optOut?: (
		payload: OptOutPayload,
		context?: SaveContext
	) => Promise<OptOutTransportResult>;
	/** Lift an opt-out on the backend. */
	liftOptOut?: (
		payload: LiftOptOutPayload,
		context?: SaveContext
	) => Promise<LiftOptOutTransportResult>;
	/**
	 * Link `user` to the subject. A transport whose backend answers with
	 * another id for the subject, such as the UUID of a `sub_` id, returns
	 * it, and the kernel moves the visitor to it.
	 */
	identify?: (
		user: KernelUser,
		subjectId: string | null
		// oxlint-disable-next-line no-invalid-void-type -- A transport with nothing to report returns `Promise<void>`.
	) => Promise<{ subjectId?: string; optOut?: OptOutAnswer } | void>;
	/**
	 * Load the server-side record of a subject as validated receipts. The
	 * kernel calls it after `identify` succeeds and applies the result through
	 * the hydration boundary, never as a choice.
	 */
	loadSubjectRecord?: (subjectId: string) => Promise<HydrationRecords | null>;
}

/**
 * Kernel event surface. Stable event names.
 */
export type KernelEvent =
	| {
			/** An external authority should open its preferences. */
			type: 'preferences:requested';
	  }
	| {
			/**
			 * The visitor's stored records were cleared. The kernel drops its
			 * queued saves and subject reassignments, so nothing from before
			 * the clear replays.
			 */
			type: 'records:cleared';
	  }
	| {
			/** An explicit accept, reject or save recorded a choice. */
			type: 'choice:recorded';
			snapshot: ConsentSnapshot;
			/** Categories whose receipt this action replaced. */
			confirmed: readonly OptionalConsentCategory[];
			actionAt: number;
			/** Surface the action is attributed to. */
			uiSource: SaveUISource;
			/** Whether the action accepted all, only necessary, or a custom selection. */
			consentAction: SavePayload['consentAction'];
			/** Milliseconds from the surface's first impression to this action, when known. */
			timeToDecisionMs?: number;
			/** The experiment arm the visitor ran, when an experiment is assigned. */
			experiment?: ExperimentAssignment;
			/** Software made the choice for the visitor. */
			actor?: ConsentActor;
			/** Software prepared the choice and the visitor confirmed it. */
			preparedBy?: ConsentActor;
	  }
	| {
			/** A prompt surface became visible. */
			type: 'surface:shown';
			surface: PromptSurface;
			/** Epoch milliseconds of this impression. */
			shownAt: number;
			snapshot: ConsentSnapshot;
			/** The experiment arm the surface rendered with, when an experiment is assigned. */
			experiment?: ExperimentAssignment;
	  }
	| {
			/** Effective permissions changed by value (choice, policy, expiry, privacy). */
			type: 'permissions:changed';
			snapshot: ConsentSnapshot;
			previous: Readonly<ConsentState>;
	  }
	| {
			/** The current notice was explicitly dismissed. Permissions unchanged. */
			type: 'notice:dismissed';
			snapshot: ConsentSnapshot;
			dismissal: NoticeDismissal;
			/**
			 * Surface the notice was dismissed from: the snapshot's `activeUI`,
			 * so `none` for a programmatic dismissal with no prompt open.
			 */
			surface: SaveUISource;
			/**
			 * Milliseconds from the surface's first impression to the dismissal.
			 * Omitted when no prompt surface was open, the surface was never
			 * shown, or the clock moved backwards.
			 */
			timeToDecisionMs?: number;
			/** Experiment arm active at the dismissal. */
			experiment?: ExperimentAssignment;
			/** Software dismissed the notice for the visitor. */
			actor?: ConsentActor;
	  }
	| {
			/** A durable opt-out was recorded, by explicit action or detected GPC. */
			type: 'opt-out:recorded';
			snapshot: ConsentSnapshot;
			optOut: Readonly<OptOutRecord>;
			actionAt: number;
			uiSource?: SaveUISource;
			/** Software opted out for the visitor. */
			actor?: ConsentActor;
	  }
	| {
			/** A durable opt-out was lifted, by `optIn()` or a preference save. */
			type: 'opt-out:lifted';
			snapshot: ConsentSnapshot;
			actionAt: number;
			uiSource?: SaveUISource;
	  }
	| {
			/**
			 * The backend's effective opt-out state replaced the local record,
			 * without creating a new local act or sending a request.
			 */
			type: 'opt-out:synced';
			snapshot: ConsentSnapshot;
			optOut: Readonly<OptOutRecord> | null;
	  }
	| { type: 'overrides:set'; snapshot: ConsentSnapshot }
	| { type: 'user:identified'; snapshot: ConsentSnapshot }
	| {
			/**
			 * The subject ID changed to a canonical one: a save resolved the
			 * server's subject, a subject was reassigned, or another tab's ID
			 * replaced one generated here that nothing used yet.
			 */
			type: 'subject:resolved';
			snapshot: ConsentSnapshot;
			/**
			 * The ID this one replaced, so anything recorded under it can be
			 * moved to the new one. Omitted when there was none.
			 */
			previousSubjectId?: string;
	  }
	| { type: 'iab:set'; snapshot: ConsentSnapshot }
	| {
			/** The declared vendor list changed. */
			type: 'vendors:set';
			snapshot: ConsentSnapshot;
	  }
	| {
			/** An explicit save changed which vendors are denied. */
			type: 'vendors:recorded';
			snapshot: ConsentSnapshot;
			actionAt: number;
	  }
	| { type: 'init:applied'; snapshot: ConsentSnapshot }
	| {
			/** Transport initialization failed and the first layer stayed hidden. */
			type: 'init:failed';
			error: unknown;
			/** One-based attempt number. */
			attempt: number;
			/** Scheduled retry delay, or `null` when no retry remains. */
			nextRetryMs: number | null;
	  }
	| {
			/** A queued consent save was attempted again. */
			type: 'save:replayed';
			subjectId: string;
			ok: boolean;
			/**
			 * The backend's code when it refused the save for good, for
			 * example `policy_snapshot_expired`. The save left the queue and
			 * the choice stays recorded in the browser only.
			 */
			rejected?: string;
	  }
	| { type: 'command:init:started' }
	| { type: 'command:init:completed'; result: InitResult }
	| { type: 'command:opt-out:started' }
	| { type: 'command:opt-out:completed'; result: OptOutResult }
	| { type: 'command:save:started' }
	| { type: 'command:save:completed'; result: SaveResult }
	| { type: 'command:error'; command: string; error: unknown };

/**
 * Listener signature for subscriptions and events.
 */
export type Listener<T> = (value: T) => void;

/**
 * Returned by `subscribe()` / `events.on()`. Call to stop listening.
 */
export type Unsubscribe = () => void;

/**
 * Result returned by `commands.init()`.
 */
export interface InitResult {
	ok: boolean;
	error?: unknown;
}

/**
 * Input accepted by `commands.save()`.
 * - `'all'` confirms every category in the active scope with `true`.
 * - `'none'` confirms every category in the active scope with `false`.
 * - an object confirms exactly its own optional category keys, and its
 *   `vendors` map, when present, the per-vendor grants alongside them.
 * - omitted confirms the presented selection for the active scope: the
 *   staged draft value, else the explicit value, else the model's displayed
 *   default. Never the masked effective permissions.
 */
export type SaveInput =
	| 'all'
	| 'none'
	| (Partial<ConsentState> & {
			/**
			 * Per-vendor grants confirmed by this action, keyed by vendor id.
			 * Overrides the staged vendor draft. Ignored when the model is
			 * `iab`. The same map can travel in the save context instead.
			 */
			vendors?: Record<string, boolean>;
	  });

/**
 * Result returned by `commands.save()`. `ok: false` with `issues` means the
 * input was rejected atomically and nothing changed.
 */
export interface SaveResult {
	ok: boolean;
	subjectId?: string;
	/** Categories this save confirmed. Empty when nothing was recorded. */
	confirmed?: readonly OptionalConsentCategory[];
	/** Authoritative effective opt-out returned by the backend, when valid. */
	optOut?: OptOutAnswer;
	issues?: RecordIssue[];
	/** Failure detail when a save is rejected before or during submission. */
	error?: Error;
}

/** Result returned by `commands.dismissNotice()`. */
export type NoticeDismissResult =
	| { ok: true; dismissal: NoticeDismissal }
	| { ok: false; reason: 'not-required' };

/** Result returned by `commands.optOut()`. */
export type OptOutResult =
	| { ok: true; optOut: Readonly<OptOutRecord>; changed: boolean }
	| { ok: false; reason: 'not-available' };

/** Result returned by `commands.optIn()`. */
export type OptInResult =
	| { ok: true; optOut: null }
	| {
			ok: false;
			reason: 'not-opted-out' | 'gpc-active' | 'held-by-account';
	  };

/**
 * The public kernel contract.
 */
export interface ConsentKernel {
	/**
	 * Cancel background retries, the deadline timer and browser listeners.
	 * Idempotent. Snapshot reads and explicit commands remain available.
	 */
	dispose: () => void;
	/** Returns the current snapshot. Cheap, non-allocating. */
	getSnapshot: () => ConsentSnapshot;
	/**
	 * A number that changes whenever the stored records are replaced:
	 * hydrated, cleared or swapped for another subject's. An addon that
	 * starts asynchronous work from the current records reads it first and
	 * drops the result if it changed meanwhile, as `@inth/sdk/iab` does.
	 */
	getRecordsGeneration: () => number;

	/**
	 * Returns the immutable revision-0 snapshot — the state a server render
	 * saw. Hydration-time consumers must render from this, not the live
	 * snapshot.
	 */
	getServerSnapshot: () => ConsentSnapshot;

	/**
	 * Subscribe to snapshot changes. Returns an unsubscribe function.
	 */
	subscribe: (listener: Listener<ConsentSnapshot>) => Unsubscribe;

	/**
	 * Re-evaluate at `now` (default `Date.now()`). Gates call this before a
	 * time-sensitive decision so an elapsed expiry cannot hide behind a
	 * delayed timer. Advances the snapshot only when something changed.
	 */
	refresh: (now?: number) => ConsentSnapshot;

	/**
	 * Sync mutations. Notify subscribers synchronously.
	 */
	readonly set: {
		/** Replace external CMP permissions. Only available when configured at construction. */
		externalPermissions: (permissions: Partial<ConsentState>) => void;
		/** Replace configured categories, retain discovered categories, and re-evaluate completion. */
		consentCategories: (
			categories: readonly AllConsentNames[] | undefined
		) => void;
		/** Add categories used by integrations. Retained for this kernel lifetime. */
		registerConsentCategories: (categories: readonly AllConsentNames[]) => void;
		/** Stages draft values a no-input `save()` confirms. Never a grant. */
		draft: (input: Partial<ConsentState>) => void;
		overrides: (input: KernelOverrides) => void;
		language: (code: string) => void;
		/**
		 * Contract 2: what the site knows of the visitor's age (impl/sdk.md
		 * §3.3), in whole years. Gates read closed until `/init` answers for
		 * it; never stored. A contract-1 kernel has none.
		 */
		age?: (age: SiteAge) => void;
		subjectId: (id: string | null) => void;
		/** Replace or clear the identified user. Drops any previous user's account layer synchronously. */
		user: (user: KernelUser | null) => void;
		/** Detected user-agent privacy signals. */
		privacySignals: (input: { gpc?: boolean }) => void;
		/** Set the active UI surface. */
		activeUI: (ui: KernelActiveUI) => void;
		/**
		 * Record the presentation experiment arm this visitor runs; `null`
		 * runs no experiment. `gate` decides per policy whether the arm is
		 * shown, and a rejected arm is withheld until a policy accepts it. A
		 * held prompt stays held until a gate is set or the experiment is
		 * cleared.
		 */
		experiment: (
			assignment: ExperimentAssignment | null,
			gate?: ExperimentGate
		) => void;
		/** Patch the IAB slice. Creates the slice if currently null. */
		iab: (patch: Partial<KernelIABState>) => void;
		/**
		 * Merge declared vendors. Existing ids keep higher-priority presentation.
		 * Pass `replaceSource` to drop that source's previous entries first, so a
		 * caller that owns the source can remove a vendor and not only add one.
		 */
		vendors: (
			patch: Partial<KernelVendorsState>,
			options?: { replaceSource?: VendorSource }
		) => void;
	};

	/**
	 * Async commands. These are the places where I/O lives.
	 */
	readonly commands: {
		init: () => Promise<InitResult>;
		/**
		 * Apply and persist consent. All/none only change the supplied categories,
		 * falling back to the current policy scope.
		 * Hidden values are preserved; partial-policy bulk actions are recorded as custom.
		 * @param input - Explicit values, all/none, or omitted to save current choices.
		 * @param context - Displayed categories and optional addon confirmation metadata.
		 * @returns SaveResult with ok indicating transport acceptance. Local changes
		 * remain applied on failure. Transport exceptions resolve with ok: false
		 * and queue the payload for retry.
		 */
		save: (
			input?: SaveInput,
			context?: {
				/** Narrow all/none or omitted input to these displayed policy categories. */
				categories?: readonly AllConsentNames[];
				/** Addon confirmation time captured before asynchronous encoding. Never for hydration or renewal. */
				actionAt?: number;
				/** Validated addon authority confirmed by this action.
				 * @internal
				 */
				iabAuthority?: KernelIABAuthority;
				/**
				 * Per-vendor grants confirmed by this action. Overrides the staged
				 * vendor draft and the `vendors` key of an object input. Ignored
				 * when the model is `iab`.
				 */
				vendors?: Record<string, boolean>;
				/** Surface to attribute the save to. Defaults to the snapshot's `activeUI`. */
				uiSource?: SaveUISource;
				/**
				 * Software made this choice for the visitor (`metadata.actor`).
				 * Only refusals are recorded for `'agent'`: a grant in the input
				 * keeps the person's own decision, without an error. Needs the
				 * consent tools (`@inth/sdk/agent`) loaded; without them the
				 * save fails with `ok: false`.
				 */
				actor?: ConsentActor;
				/** Software prepared it and the visitor pressed Save (`metadata.preparedBy`). */
				preparedBy?: ConsentActor;
				/**
				 * `false` when the person approved only some grants: grants they
				 * already held keep their decisions and expiry, not renewed.
				 * Needs the consent tools loaded, as `actor` does.
				 *
				 * @internal
				 */
				renew?: false;
				/**
				 * The save records a statutory right from a rights control on an
				 * open surface, such as the sale control in Your Privacy Choices.
				 * The surface stays open so the visitor sees the outcome, and
				 * while a choice prompt is owed the save answers it with an
				 * acknowledgement: the categories it does not record keep their
				 * defaults (BNR-05, RIGHT-08).
				 *
				 * @internal
				 */
				rightsControl?: boolean;
				/**
				 * `false` records only the categories in an object input: a
				 * switch the visitor never answered stays unanswered instead of
				 * being saved at the value the dialog would show. Defaults to
				 * `true`, as the dialog's Save does.
				 *
				 * @internal
				 */
				includeUntouched?: false;
				/**
				 * `false` keeps a refused save out of `command:error`: the caller
				 * handles the refusal itself, as the consent gate does by opening
				 * the settings. The result still reports it.
				 *
				 * @internal
				 */
				reportRefusal?: false;
			}
		) => Promise<SaveResult>;
		/**
		 * Whether `save(input, context)` would succeed now, with nothing
		 * recorded and no `command:error`. It runs the checks `save` runs and
		 * previews the record it would queue against the current state. A
		 * save that is accepted can still leave a gate closed, as when a
		 * refusal kept from an older record covers part of a category.
		 * `false` without a live policies session, while an external CMP owns
		 * consent, and for an input that records an objection before a grant
		 * of the same purpose.
		 *
		 * @internal
		 */
		canSave?: (
			input: Exclude<SaveInput, 'all' | 'none'>,
			context?: {
				vendors?: Record<string, boolean>;
				uiSource?: SaveUISource;
				actionAt?: number;
				includeUntouched?: false;
			}
		) => boolean;
		/**
		 * Dismiss the current notice. Only while `promptRequirement.kind === 'notice'`.
		 *
		 * @param context - Optional dismissal time captured before the call,
		 * such as a tap made before hydration. A future or invalid time falls
		 * back to now.
		 */
		dismissNotice: (context?: {
			/** When the visitor dismissed the notice. Defaults to now. */
			actionAt?: number;
			/** Software dismissed it for the visitor. Carried on the event only. */
			actor?: ConsentActor;
		}) => Promise<NoticeDismissResult>;
		/**
		 * Record a durable opt-out in one step, without opening preferences or
		 * touching `explicitChoice`.
		 */
		optOut: (context?: {
			uiSource?: SaveUISource;
			actionAt?: number;
			/** Software opted out for the visitor (`metadata.actor`). */
			actor?: ConsentActor;
			/**
			 * The opt-out comes from a rights control on an open surface,
			 * which stays open so the visitor sees the outcome.
			 *
			 * @internal
			 */
			rightsControl?: boolean;
		}) => Promise<OptOutResult>;
		/**
		 * Lift a device-held durable opt-out when GPC is not active.
		 */
		optIn: (context?: {
			uiSource?: SaveUISource;
			actionAt?: number;
		}) => Promise<OptInResult>;
		identify: (user: KernelUser) => Promise<void>;
	};

	/**
	 * Apply a resolved `userConsent` document from `@inth/node` `consents.check()`,
	 * or clear the account consent layer with `null`. `undefined` is a no-op.
	 */
	syncUserConsent: (value: UserConsent | null | undefined) => boolean;

	/**
	 * Typed event stream for observability, devtools, analytics.
	 */
	readonly events: {
		on: <E extends KernelEvent['type']>(
			type: E,
			listener: Listener<Extract<KernelEvent, { type: E }>>
		) => Unsubscribe;
	};
}
