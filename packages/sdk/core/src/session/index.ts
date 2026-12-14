/**
 * The contract-2 consent session (impl/sdk.md §3): opt in with
 * `createConsentSession({ contract: 2, … })`. It reads the policy from
 * `/v1/consent/init`, mirrors subject state with the policies
 * engine, sends every act through the append-only outbox to
 * `/v1/consent/commands`, stores record v4 and answers `has()` from its
 * gates. Contract 1 (today's runtime) is untouched.
 *
 * `createSessionKernel` puts the session behind the `ConsentKernel` shape
 * framework adapters read.
 *
 * @packageDocumentation
 */

// oxlint-disable-next-line oxc/no-barrel-file -- One module.
export {
	type SessionKernelConfig,
	createSessionKernel,
} from '../kernel/session-kernel';
export {
	commitDeferredFirstPaintTap,
	getKernelSession,
	onKernelSession,
	wakeKernelSession,
} from './session-kernel-bridge';
export {
	sessionRuntimeLoader,
	type SessionRuntimeModule,
} from './session-runtime-loader';
export type { IABGateNeeds, IABVendorGateCheck } from '../modules/gate-key';
export {
	type SessionSnapshot,
	firstPaintBootSnapshot,
	sessionTapsOf,
} from '../kernel/session-snapshot.model';
export {
	INTH_VERSION_HEADER,
	identifyInit,
	inthVersionHeaders,
} from '../libs/inth-version-header';
export { type PoliciesOptions, policies } from './policies';
export {
	type ServerInit,
	serverInitAnswers,
	withServerInit,
} from './server-init';
export {
	type ExperimentArmLayout,
	type ExperimentLayoutPolicyCheck,
	applyExperimentLayoutToPolicy,
	assignSessionExperiment,
	experimentLayoutConflict,
	experimentLayoutFor,
	experimentThemeFor,
	seedSessionExperiment,
	validateSessionExperiment,
} from './experiment';
export {
	type ConsentSession,
	type ConsentSessionOptions,
	type CookieWriter,
	type GuardianActor,
	type PendingOptBackInRequest,
	type PressFailure,
	type PressOptions,
	type PressResult,
	type PressedAct,
	type SaveOptions,
	type SessionCapture,
	type SessionDismissal,
	type SessionGateInput,
	type SessionGateReason,
	type SessionSlotText,
	type SessionGateResult,
	type SessionStatus,
	type SessionView,
	type WordingFormatter,
} from './session';
export { createConsentSession } from './create-consent-session';
export {
	canonicalChoicePurposes,
	declaredConsentCategories,
	sameChoicePurposes,
	type DeclaredCategoriesInput,
} from './choice-purposes.model';
export {
	type ClientPolicy,
	type PolicyView,
	SUPPORTED_SEMANTICS,
	toClientPolicy,
	toPolicyView,
} from './client-policy.model';
export { acceptedSessionExperiment } from './accepted-experiment';
export {
	type GateSource,
	type HasTarget,
	type LegacyCondition,
	hasIn,
} from './has';
export {
	type DecisionKey,
	type StoredDecision,
	type StoredStateV4,
	RECORD_V4_COOKIE_MAX_BYTES,
	RECORD_V4_KEY,
	TEST_RECORD_V4_KEY,
	decisionKey,
	decodeRecordV4,
	decodeRecordV4Cookie,
	encodeRecordV4Cookie,
	resolveRecordKey,
} from './record-v4.model';
export {
	type KeyValueStore,
	type QueuedAct,
	OUTBOX_V2_KEY,
	TEST_OUTBOX_V2_KEY,
} from './outbox';
export { type SessionClock, createSessionClock } from './clock';
export {
	type FetchLike,
	type V2Transport,
	type V2TransportOptions,
	type V2View,
	ConsentRequestError,
	TEST_CONTEXT_HEADER,
	UnsupportedInitSchemaError,
	V2_ROUTES,
	createV2Transport,
	lazyTransport,
} from './transport';
export { type V3Records, importV3 } from './legacy-import.model';
export type {
	FirstPaintNoticeAtCollection,
	FirstPaintPayload,
	FirstPaintPrivacyChoicesLink,
	FirstPaintSignalStatus,
	FirstPaintSurfaceData,
} from '../consent-kernel.model';
export {
	firstPaintGateView,
	firstPaintHas,
	firstPaintScriptGate,
	firstPaintViewHas,
	isFirstPaintRemoteScriptOpen,
	isFirstPaintScriptOpen,
} from '../modules/first-paint-gate';
export {
	firstPaintGates,
	firstPaintPayload,
	firstPaintPolicy,
	firstPaintSurfaceOf,
	serverInitOf,
} from './first-paint-surface';
export {
	type FirstPaint,
	type FirstPaintOptions,
	type FirstPaintResult,
	type InstantOutcomes,
	type ReadVerifiedStateOptions,
	type ServerState,
	type VerifiedState,
	firstPaintForRequest,
	readCookie,
	readVerifiedState,
	resolveFirstPaint,
	serverState,
} from './server';
export {
	type ManifestTransportOptions,
	type ManifestView,
	type OfflineManifestOptions,
	createManifestTransport,
	initFromManifest,
	lookupManifest,
	manifestAgeCell,
	offlinePolicyFromManifest,
} from './manifest';
export {
	isSessionIABPolicy,
	resolveSessionLocation,
} from './client-location.model';
export {
	EMPTY_OPT_OUT_STATE,
	assertRemovedOptionsAbsent,
	displayedConsentTypes,
	isRuntimeContract,
	resolveManifestTerritory,
	resolveSessionDeclaredVendors,
	resolveSessionOptOut,
	resolveSessionVendorChoice,
	sameOptOutState,
	sameVendorChoice,
	territoryRequestHeaders,
	trimTrailingSlash,
} from './client-state';
export { territoryOf } from './territory';
export {
	type CreateOwnedSessionRuntimeConfig,
	type OwnedSessionRuntime,
	type OwnedSessionRuntimeOptions,
	createOwnedSessionRuntime,
} from './owned-runtime';
export {
	type StaticManifestModuleOptions,
	createStaticV3ManifestModule,
	loadStaticV3Manifest,
} from './static-manifest';
export {
	type IABAskAgainSource,
	openBannerWhenIABAsksAgain,
} from './ask-again-iab';
export {
	type SaveSessionIABSurfaceOptions,
	type SessionIABSaveBefore,
	type SessionIABSaveState,
	iabSaveRecorded,
	saveSessionIABSurface,
	supersedePendingIABSave,
} from './save-iab';
export {
	optBackInRefusalOf,
	type OptBackInRefusal,
	type OptBackInRefusalInput,
} from './opt-back-in-refusal';
export { consentMaxDaysFromPolicy } from './consent-max-days';
