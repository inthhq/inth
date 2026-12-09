/**
 * The native boundary: every type that crosses the TurboModule, plus the
 * version handshake that guards it.
 *
 * Everything here is types and constants. There is no runtime consent logic
 * in this package on purpose — the Swift and Kotlin cores own consent state,
 * and the JavaScript layer renders it. The names it renders are this package's
 * own: see `./consent-vocabulary.model`, which holds them instead of importing the web
 * kernel, and is checked against that kernel by the vocabulary tests.
 */

export type { BootstrapPayload } from './bootstrap-payload.model';
export type {
	CommitFailureReason,
	CommitIntent,
	NativeIABChoices,
	CommitResult,
	NativeSavePayload,
	NativeSessionIntent,
	NativeSessionIntentResult,
	NativeSessionSource,
	PressFailureReason,
	PressResult,
	SessionCommandSource,
	SessionPressFailureReason,
	WireAction,
	WireCommand,
	WireDecision,
} from './commit-payload.model';
export {
	COMMIT_FAILURE_REASONS,
	PRESS_FAILURE_REASONS,
} from './commit-payload.model';
export type {
	GlobalVendorList,
	GVLDataCategory,
	GVLFeature,
	GVLPurpose,
	GVLSpecialFeature,
	GVLSpecialPurpose,
	GVLStack,
	GVLVendor,
	GVLVendorDataRetention,
	GVLVendorOverflow,
	GVLVendorUrl,
} from './global-vendor-list.model';
export type {
	ChoiceRecordedEvent,
	ConsentAction,
	ConsentEventMap,
	ConsentExperimentAssignment,
	NativeConsentEvent,
	NativeIdentityTokenExpiredEvent,
	NativeIdentityTokenRefreshSettings,
	NativeInitializedEvent,
	NativeSnapshotEvent,
	PermissionsChangedEvent,
	PromptSurface,
	SaveUISource,
	SurfaceShownEvent,
} from './native-events.model';
export {
	CONSENT_ACTIONS,
	PROMPT_SURFACES,
	SAVE_UI_SOURCES,
} from './native-events.model';
export type {
	CodeVendor,
	IABLegalBasis,
	NativeAgeInput,
	NativeCodeVendorDecisions,
	NativeCodeVendors,
	NativeCodeVendorsSaved,
	NativeGateAnswer,
	NativeHasTarget,
	SiteAge,
} from './gates.model';
export { IAB_LEGAL_BASES } from './gates.model';
export type {
	NativeOptInResult,
	OptInRefusal,
	OptInResult,
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutRefusal,
	OptOutRequest,
	OptOutResult,
	OptOutState,
	OptOutVia,
} from './opt-out.model';
export {
	EMPTY_OPT_OUT_STATE,
	OPT_IN_REFUSALS,
	OPT_OUT_LOCKS,
	OPT_OUT_RECEIPT_SCOPES,
	OPT_OUT_RECEIPT_SOURCES,
	OPT_OUT_REFUSALS,
	OPT_OUT_VIAS,
} from './opt-out.model';
export type {
	NativeOverrides,
	NativeOverridesInput,
} from './native-overrides.model';
export { defaultNativeOverrides } from './native-overrides.model';
export type {
	TrackingAuthorization,
	TrackingAuthorizationPayload,
	NativeTrackingRequestOptions,
	TrackingPresentation,
	TrackingRequestPayload,
	TrackingRequestStage,
} from './tracking-protocol.model';
export {
	parseTrackingAnsweredAt,
	parseTrackingAuthorization,
	parseTrackingRequest,
	TRACKING_AUTHORIZATION_STATUSES,
	TRACKING_PRESENTATIONS,
	TRACKING_REQUEST_STAGES,
} from './tracking-protocol.model';
export type {
	ClientPolicy,
	ClientPolicyConstraint,
	ClientPolicyNotice,
	ClientPolicyOperation,
	ClientPolicyRight,
	ClientPolicySignal,
	Envelope,
	EnvelopeControl,
	EnvelopeControlKind,
	EnvelopeLockReason,
	FirstLayer,
	PolicyAppearance,
	PolicyPalette,
	NativeSessionGate,
	NativeSessionControlText,
	NativeSessionGateState,
	NativeSessionRight,
	NativePresentation,
	NativeSessionScreen,
	NativeSessionSurface,
	RecordV4,
	SessionActivity,
	SessionActor,
	SessionAgeInput,
	SessionMirror,
	SessionPurpose,
	SessionRequirement,
	SessionScope,
	SessionStatus,
	SessionView,
	ConsentSnapshot,
	NativeAdTechProvider,
	NativeIABCommittedConsent,
	NativeIABCustomVendor,
	NativeIABDisclosure,
	NativeIABHeadlessGap,
	NativeIABPurposePartnerCounts,
	NativeIABState,
	NativeIABVendorDisclosure,
	NativeConsentSubject,
	NativeModel,
	NativeGpcSignal,
	NativePrivacySignals,
	NativeSnapshotError,
	PolicyContainer,
	PolicyResolutionFailure,
	SnapshotPolicyLayout,
	SnapshotPolicySurface,
	SnapshotResolution,
} from './consent-snapshot.model';
export {
	NATIVE_PRESENTATIONS,
	NATIVE_SESSION_SURFACES,
	POLICY_RESOLUTION_FAILURES,
	SESSION_STATUSES,
} from './consent-snapshot.model';
export type {
	AllConsentNames,
	CategoryDecision,
	ChoiceBasis,
	ConsentState,
	ConsentSubject,
	ExplicitChoice,
	KernelActiveUI,
	KernelCookieBannerCopy,
	KernelCommonCopy,
	KernelModel,
	KernelTranslationBundle,
	KernelTranslationGroups,
	KernelTranslationPair,
	KernelTranslations,
	LocationResponse,
	OptOutHolder,
	OptOutMethod,
	OptOutRecord,
	OptOutRight,
	OptionalConsentCategory,
	PolicyResolutionStatus,
	PromptReason,
	PromptRequirement,
	RestrictionReason,
} from './consent-vocabulary.model';
export {
	ACTIVE_SURFACES,
	CONSENT_CATEGORIES,
	NATIVE_MODELS,
	OPT_OUT_HOLDERS,
	OPT_OUT_METHODS,
	OPT_OUT_RIGHTS,
	OPTIONAL_CONSENT_CATEGORIES,
	PROMPT_REASONS,
	RESTRICTION_REASONS,
} from './consent-vocabulary.model';
export {
	describeProtocolMismatch,
	isProtocolVersionSupported,
	MAX_SUPPORTED_PROTOCOL_VERSION,
	MIN_SUPPORTED_PROTOCOL_VERSION,
	PROTOCOL_VERSION,
} from './protocol-version.model';

export {
	ADDITIVE_SNAPSHOT_DEFAULTS,
	BRIDGE_SNAPSHOT_KEYS,
	KERNEL_OWNED_KEYS,
	SNAPSHOT_KEYS,
	describeSnapshotWireDrift,
	withAdditiveSnapshotDefaults,
} from './snapshot-wire-shape.model';
export type { WireDriftOptions } from './snapshot-wire-shape.model';

/**
 * Events the native module emits. The payload of each is a JSON string.
 *
 * The core never pushes a snapshot the JavaScript side already holds: it
 * emits the new `revision` and a mounted subscriber pulls with
 * `getSnapshot()`.
 */
export const NATIVE_EVENT_NAMES = ['initialized', 'snapshot', 'error'] as const;

/**
 * One of {@link NATIVE_EVENT_NAMES}.
 */
export type NativeEventName = (typeof NATIVE_EVENT_NAMES)[number];

/**
 * The consent events the native core sends, with web's names camel-cased
 * (`choice:recorded` is `choiceRecorded`). Each payload is a JSON
 * {@link NativeConsentEvent}.
 */
export const CONSENT_EVENT_NAMES = [
	'choiceRecorded',
	'surfaceShown',
	'permissionsChanged',
] as const;

/** One of {@link CONSENT_EVENT_NAMES}. */
export type ConsentEventName = (typeof CONSENT_EVENT_NAMES)[number];

/**
 * Name the native cores register the TurboModule under, and the name the
 * JavaScript side looks it up by. It is the single agreed identifier between
 * the Codegen spec, the Swift module, and the Android module.
 */
export const NATIVE_INTH_MODULE_NAME = 'Inth';
