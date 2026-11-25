/**
 * The native boundary: every type that crosses the TurboModule, plus the
 * version handshake that guards it.
 *
 * Everything here is types and constants. There is no runtime consent logic
 * in this package on purpose — the Swift and Kotlin cores own consent state,
 * and the JavaScript layer renders it. The names it renders are this package's
 * own: see `./vocabulary`, which holds them instead of importing the web
 * kernel, and is checked against that kernel by the vocabulary tests.
 */

export type { BootstrapPayload } from './bootstrap';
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
	WireAction,
	WireCommand,
	WireDecision,
} from './commit';
export { COMMIT_FAILURE_REASONS } from './commit';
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
} from './gvl';
export type { NativeInitializedEvent, NativeSnapshotEvent } from './events';
export type { NativeOverrides, NativeOverridesInput } from './overrides';
export { defaultNativeOverrides } from './overrides';
export type {
	TrackingAuthorization,
	TrackingAuthorizationPayload,
	NativeTrackingRequestOptions,
	TrackingPresentation,
	TrackingRequestPayload,
	TrackingRequestStage,
} from './tracking';
export {
	parseTrackingAnsweredAt,
	parseTrackingAuthorization,
	parseTrackingRequest,
	TRACKING_AUTHORIZATION_STATUSES,
	TRACKING_PRESENTATIONS,
	TRACKING_REQUEST_STAGES,
} from './tracking';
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
	NativeSessionGate,
	NativeSessionControlText,
	NativeSessionGateState,
	NativeSessionRight,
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
	PolicyResolutionFailure,
	SnapshotResolution,
} from './snapshot';
export {
	NATIVE_SESSION_SURFACES,
	POLICY_RESOLUTION_FAILURES,
	SESSION_STATUSES,
} from './snapshot';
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
	OptionalConsentCategory,
	PolicyResolutionStatus,
	PromptReason,
	PromptRequirement,
	RestrictionReason,
} from './vocabulary';
export {
	ACTIVE_SURFACES,
	CONSENT_CATEGORIES,
	NATIVE_MODELS,
	OPTIONAL_CONSENT_CATEGORIES,
	PROMPT_REASONS,
	RESTRICTION_REASONS,
} from './vocabulary';
export {
	describeProtocolMismatch,
	isProtocolVersionSupported,
	MAX_SUPPORTED_PROTOCOL_VERSION,
	MIN_SUPPORTED_PROTOCOL_VERSION,
	PROTOCOL_VERSION,
} from './version';

export {
	ADDITIVE_SNAPSHOT_DEFAULTS,
	BRIDGE_SNAPSHOT_KEYS,
	KERNEL_OWNED_KEYS,
	SNAPSHOT_KEYS,
	describeSnapshotWireDrift,
	withAdditiveSnapshotDefaults,
} from './wire-shape';
export type { WireDriftOptions } from './wire-shape';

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
 * Name the native cores register the TurboModule under, and the name the
 * JavaScript side looks it up by. It is the single agreed identifier between
 * the Codegen spec, the Swift module, and the Android module.
 */
export const NATIVE_INTH_MODULE_NAME = 'Inth';
