/**
 * `@inth/sdk/engine` — kernel-first consent engine.
 *
 * Design goals:
 * - Pure construction: `createConsentKernel()` has zero side effects.
 *   No window writes, no observers, no network, no DOM.
 * - Framework-neutral contract: `getSnapshot() / subscribe() / set.* / commands.* / events`.
 *   No store library types leaked. Adapters own reactivity.
 * - Isomorphic-safe: imports cleanly in Node, RSC, edge runtimes.
 * - Opt-in side effects: persistence, blockers, script loader, banner fetch
 *   live in `@inth/sdk/modules/*` — adapters call them inside useEffect /
 *   onMounted / onMount. Never at kernel construction.
 */

export type {
	CategoryDecision,
	ChoiceBasis,
	CONSENT_CATEGORY,
	ConsentEvaluation,
	ConsentSubject,
	EvaluationPolicy,
	ExplicitChoice,
	NoticeDismissal,
	OptionalConsentCategory,
	PromptReason,
	PromptRequirement,
	RecordIssue,
	RestrictionReason,
} from './consent-record';
export {
	CONSENT_CATEGORIES,
	createEvaluationPolicy,
	evaluateConsentRecord,
	OPT_OUT_REPROMPT_WAIT_MS,
	OPTIONAL_CONSENT_CATEGORIES,
	optInPromptAllowedAt,
	optOutDecidingCategory,
	optOutDenyCategories,
	policyOptOutCategories,
	saveWouldLiftOptOut,
} from './consent-record';
export { consentPending } from './consent-pending';
export { createConsentKernel } from './kernel';
export { hasIn } from './session/has';
export { contractTwoHas, sessionHas } from './session/contract-two-gates';
export type { HasTarget, LegacyCondition } from './session/has';

export {
	DEFAULT_IAB_CONSENT_STORAGE_DAYS,
	formatIABConsentStorage,
	resolveIABConsentStorageDays,
	resolveIABBannerCopy,
	resolveIABBannerSummary,
	IAB_BANNER_MAX_DISPLAY_ITEMS,
} from './libs/iab-banner-summary';
export type {
	IABBannerCopy,
	ResolveIABBannerSummaryOptions,
} from './libs/iab-banner-summary';
export type {
	ClearOnRevocationConfig,
	ClearOnRevocationCookie,
	ClearOnRevocationTargets,
} from './modules/clear-on-revocation';
export type { KernelIABControls } from './modules/iab-controls';
export {
	getIABControls,
	registerIABControls,
	subscribeIABControls,
} from './modules/iab-controls';
export type {
	InthWindowDebug,
	WindowDebugHandle,
	WindowDebugMode,
	WindowDebugModeInput,
	WindowDebugOptions,
} from './modules/window-debug';
export { createWindowDebug } from './modules/window-debug';
export type { RememberedDecisionInputs } from './transports/decision-inputs.model';
export { decisionInputsMatchOverrides } from './transports/decision-inputs.model';
export type {
	CachedGvl,
	FetchCachedGvlOptions,
	GvlCache,
} from './transports/gvl-cache.model';
export { clearGvlCache, fetchCachedGvl } from './transports/gvl-cache.model';
export type {
	InthApiErrorCode,
	InthApiErrorDetail,
} from './transports/v1/inth-api-error';
export { InthApiError, isInthApiError } from './transports/v1/inth-api-error';
export type {
	V1HostedTransport,
	V1HostedTransportOptions,
} from './transports/v1/hosted';
export { createV1HostedTransport } from './transports/v1/hosted';
export { InthApiSaveRejectedError } from './transports/v1/inth-api-save-rejected-error';
export {
	ConsentSaveRejectedError,
	isConsentSaveRejection,
} from './transports/consent-save-rejected-error';
export {
	initOutputToKernelConfig,
	mapInitOutputToInitResponse,
	mergeInitOutputIntoKernelConfig,
} from './transports/init-output';
export type {
	HostedModeFactory,
	HostedModeOptions,
	ProviderTransportContext,
	ProviderTransportFactory,
	ProviderTransportKind,
} from './transports/mode';
export { earlyInitModes } from './transports/early-init-modes';
export type { EarlyInitMode } from './transports/early-init-modes';
export type {
	ConsentMode,
	ConsentModeType,
	HostedMode,
	ManifestMode,
	TestingMode,
	TestingModeOptions,
} from './modes';
export { hosted } from './modes';
export type { ConsentTesting } from './transports/testing';
export type {
	AdTechProvider,
	ConfirmedCoverage,
	ConsentActor,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	FirstLayer,
	SessionView,
	SignalObservations,
	SnapshotGate,
	SnapshotPolicy,
	GlobalVendorList,
	HydrationRecords,
	HydrationResult,
	InitContext,
	InitResponse,
	InitResult,
	KernelActiveUI,
	KernelBranding,
	KernelConfig,
	KernelHosting,
	KernelEvent,
	KernelIABAuthority,
	KernelIABState,
	KernelJourney,
	KernelModel,
	KernelOverrides,
	KernelPrivacySignals,
	KernelTranslations,
	KernelTransport,
	KernelUser,
	KernelVendorsState,
	LiftOptOutPayload,
	LiftOptOutTransportResult,
	Listener,
	LocationResponse,
	NonIABVendor,
	NoticeDismissResult,
	OptInResult,
	OptOutHolder,
	OptOutMethod,
	OptOutPayload,
	OptOutRecord,
	OptOutResult,
	OptOutRight,
	OptOutTransportResult,
	PolicyResolution,
	PolicyScopeMode,
	ResolvedPolicyRule,
	ResolvedVendor,
	PromptSurface,
	SaveInput,
	SaveContext,
	SavePayload,
	SaveUISource,
	SaveResult,
	TranslationsResponse,
	Unsubscribe,
	UserConsent,
	Vendor,
	VendorChoice,
	VendorSource,
} from './consent-kernel.model';

// -- Consent categories --------------------------------------------------------
export type { AllConsentNames, ConsentType } from './consent/consent-types';
export { allConsentNames, consentTypes } from './consent/consent-types';

// -- Consent conditions --------------------------------------------------------
export type { HasCondition } from './libs/has';
export { has } from './libs/has';
export { policyDefault } from './consent/consent-types';

// -- Storage -------------------------------------------------------------------
export type { StorageConfig } from './libs/cookie';
export { getRootDomain } from './libs/cookie';

// -- Blockers ------------------------------------------------------------------
export type {
	BlockedRequestInfo,
	NetworkBlockerConfig,
	NetworkBlockerRule,
} from './modules/network-blocker/network-blocker-config.model';
export type { IframeBlockerOptions } from './modules/iframe-blocker';

// -- Script loader -------------------------------------------------------------
export type {
	Script,
	ScriptCallbackInfo,
	ScriptDebugAction,
	ScriptDebugEvent,
	ScriptDebugEventInput,
	ScriptDebugListener,
	ScriptDebugScope,
	ScriptDebugSource,
	ScriptDeclaration,
	ScriptFields,
	ScriptLifecycleCallback,
	ScriptServerStart,
	ScriptSource,
	ScriptUpdateResult,
	VendorDetails,
} from './libs/script-loader/script.model';
export {
	emitScriptDebugEvent,
	subscribeToScriptDebugEvents,
} from './libs/script-loader/debug';
// -- Provider option types -----------------------------------------------------
export type {
	AdditionalConsentConfig,
	Callback,
	Callbacks,
	CMPApi,
	CMPApiConfig,
	CMPStatus,
	DisplayStatus,
	EventStatus,
	IABConfig,
	LegalLink,
	LegalLinks,
	OnChoiceRecordedPayload,
	OnPermissionsChangedPayload,
	OnErrorPayload,
	OnSurfaceShownPayload,
	Overrides,
	PingData,
	PublisherRestriction,
	SSRInitialData,
	SSRInitRequestContext,
	SSRInitRequestMetadata,
	TCData,
	TCDataOutsideTCF,
	TCFApi,
	TCFApiCallback,
	TCFConsentData,
	User,
} from './options';
export type { ActiveUI, Model } from './consent-kernel.model';

// -- Prefetch ------------------------------------------------------------------
export type { PrefetchOptions } from './libs/prefetch';
export {
	buildPrefetchScript,
	getMatchingPrefetchedInitialData,
	insertPrefetchScript,
	PREFETCH_SCRIPT_ID,
	primePrefetchedInitialData,
} from './libs/prefetch';

// -- Translations --------------------------------------------------------------
export type {
	CommonTranslations,
	ConsentManagerDialogTranslations,
	ConsentTypesTranslations,
	ConsentTypeTranslations,
	CookieBannerTranslations,
	I18nConfig,
	IABTranslations,
	LegalLinksTranslations,
	OptOutTranslations,
	TranslationConfig,
	Translations,
	TriggerTranslations,
} from '@inth/sdk-translations';
export {
	deepMergeTranslations,
	detectBrowserLanguage,
	mergeTranslationConfigs,
	prepareTranslationConfig,
} from '@inth/sdk-translations';
export {
	applyTranslationOverrides,
	defaultTranslationConfig,
	resolveLocalTranslations,
} from './translations';
export type { TranslationOverrides } from './translations';

// -- Schema re-exports ---------------------------------------------------------
export type {
	Branding,
	InitOutput,
	PolicyPrompt,
	PolicyResolutionFailure,
	PolicyRule,
	PolicyRulePresets,
	RecommendedPolicyRulesOptions,
} from '@inth/sdk-schema/types';
export {
	normalizePolicyRule,
	policyRulePresets,
	recommendedPolicyRules,
	readPolicyResolutionWire,
	resolvePolicyRules,
	writePolicyResolutionWire,
	fallbackPolicyRule,
	safeFallbackPolicyRule,
} from '@inth/sdk-schema/types';
export { resolveConsentPresentation } from './libs/policy-actions';
export { resolvePrivacyChoicesLink } from './libs/resolve-privacy-choices-link';
export type { PrivacyChoicesLinkState } from './libs/resolve-privacy-choices-link';
export {
	PHONE_LAYOUT_MAX_WIDTH,
	PHONE_LAYOUT_QUERY,
} from './libs/phone-layout.model';
export {
	DEFAULT_CONSENT_CONTAINER,
	resolveLayout,
} from './libs/consent-layout.model';
export type {
	BannerEdge,
	CardPosition,
	ConsentBlockingConstraint,
	ConsentContainer,
	ConsentContainerType,
	ConsentEdgeStyle,
	ConsentFlow,
	ConsentLayoutDiagnostic,
	ConsentLayoutOptions,
	ConsentPlacement,
	ConsentViewport,
	DrawerSide,
	ResolvedConsentLayout,
	ResolveLayoutInput,
} from './libs/consent-layout.model';
export {
	announcementText,
	applyDialogCategories,
	commitBannerChoice,
	commitDialogChoice,
	confirmSaleRight,
	confirmSaleRightThen,
	copySurfaceReference,
	getSurfaceSession,
	initialSurfaceSession,
	isCurrentSurface,
	MAIN_LAYER,
	MAX_SURFACE_LAYERS,
	planCategorySwitch,
	planVendorSwitch,
	pressSaleRight,
	reduceSurfaceSession,
	resolveBannerCommit,
	resolveRightPress,
	resolveRightsReceipt,
	resolveSaleRight,
	resolveSurfaceEscape,
	topLayer,
} from './surface-session';
export type {
	BannerCommitAction,
	BannerCommitOptions,
	ConfirmSaleRightOptions,
	BannerCommitOutcome,
	BannerCommitPlan,
	BannerCommitSnapshot,
	BannerKeptOff,
	CategorySwitchPlan,
	CategorySwitchState,
	ReceiptSnapshot,
	RightCommandOptions,
	RightOption,
	RightPressInput,
	RightPressOutcome,
	RightPressResult,
	RightSource,
	RightsReceipt,
	RightsSnapshot,
	SaleRightState,
	SurfaceAnnouncement,
	SurfaceConfirmation,
	SurfaceCopy,
	SurfaceCopyFinish,
	SurfaceCopyOptions,
	SurfaceCopyStatus,
	SurfaceEscapeContext,
	SurfaceEscapeInput,
	SurfaceEscapeOutcome,
	SurfaceRight,
	SurfaceSession,
	SurfaceSessionAction,
	SurfaceSessionState,
	SurfaceSheet,
} from './surface-session';
export {
	defineExperiment,
	hostExperiment,
	seedExperiment,
} from './libs/experiment';
export {
	actionAppearanceFromTheme,
	applyExperimentAssignment,
	applyExperimentTheme,
	resolveExperimentTheme,
} from './libs/experiment-presentation';
export type { ActionAppearance } from './libs/experiment-presentation';
export type {
	ConsentExperiment,
	ExperimentActionStyle,
	ExperimentArm,
	ExperimentArmName,
	ExperimentArmTheme,
	ExperimentAssignment,
	ExperimentGate,
	ExperimentState,
	ServerExperiment,
	StartExperimentOptions,
} from './libs/experiment';
export type { ConsentJourneyOption, JourneyState } from './libs/journey.store';
export {
	EXPERIMENT_STORAGE_KEY,
	JOURNEY_STORAGE_KEY,
	OPT_OUT_CONFIRMATION_STORAGE_KEY,
} from './libs/storage-keys';
export type {
	ConsentPresentation,
	PromptPresentation,
	PreferencesPresentation,
	SurfacePresentation,
	PresentationAction,
	PresentationDiagnostic,
	ResolvedConsentPresentation,
} from './libs/policy-actions';
export {
	resolveActionLabels,
	resolveBannerAllowedAnnouncement,
	resolveCategoryTitle,
	resolveGpcNote,
	resolveIABCopy,
	resolveNoticeBarDescription,
	resolveOptInConfirmationSentence,
	resolveOptInPromptCopy,
	resolveOptOutBlockHeading,
	resolveOptOutCopy,
	resolveOptOutLink,
	resolveOptOutReceiptSentence,
	resolvePreferenceControlLabels,
	resolvePreferencesRowCopy,
	resolveAdvertisingRowCopy,
	resolvePrivacyChoicesBannerCopy,
	resolvePrivacyChoicesCopy,
	resolvePrivacyChoicesDialogCopy,
	resolvePrivacyChoicesRegime,
	resolvePrivacyChoicesVariant,
	resolvePromptCopy,
	resolveReceiptScope,
	resolveRightsBundle,
	resolveRightsPhrases,
	resolveRightsReceiptCopy,
	resolveSaleAnnouncement,
	resolveSaleRightCopy,
	resolveSwitchAnnouncement,
	resolveSurfaceTranslations,
	resolveTriggerLabels,
	resolveVendorListCopy,
	resolveVendorTableCopy,
	scopePhrase,
} from './libs/consent-copy';
export type {
	OptInPromptCopy,
	OptOutLinkIcon,
	OptOutLinkVariant,
	PreferencesRowCopy,
	PrivacyChoicesBannerCopy,
	PrivacyChoicesDialogCopy,
	PrivacyChoicesPromptVariant,
	PrivacyChoicesSubject,
	PreferenceControl,
	PromptCopy,
	ResolvedIABCopy,
	ResolvedOptOutLink,
	RightsBundle,
	RightsPhrases,
	RightsReceiptCopy,
	RightsReceiptInput,
	SaleAnnouncementOutcome,
	SaleRightCopy,
	VendorTableCopy,
} from './libs/consent-copy';
export {
	isOptedOut,
	resolveCategoryOptOutLock,
	resolveOptOut,
	resolveOptOutReceipt,
	resolveOptOutState,
} from './libs/opt-out-state.model';
export type {
	CategoryOptOutLockSnapshot,
	OptOutCheckSnapshot,
	OptOutLocalAct,
	OptOutLock,
	OptOutReceipt,
	OptOutReceiptData,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutState,
	OptOutVia,
	ResolvedOptOutState,
} from './libs/opt-out-state.model';

export type { ConsentGateInput } from './modules/has';
export {
	deniedVendorIds,
	evaluateConsent,
	getEffectiveGateState,
	isVendorAllowed,
	isVendorDenied,
} from './modules/has';
export type { RevocationReloadOptions } from './modules/revocation-reload';
export {
	hasRevokedPermission,
	isRevocationReloadEnabled,
	watchRevocationReload,
	willReloadOnRevocation,
} from './modules/revocation-reload';
export type { ResolveVendorsInput, VendorOwner } from './libs/vendors';
export {
	declareOwnedVendors,
	declareScripts,
	forgetOwnedVendors,
} from './libs/vendors';
export { vendorsListedUnder } from './libs/vendor-listing';
export { deferInitGvl } from './transports/gvl-reference.model';
export {
	IAB_UNAVAILABLE_ERROR_CODE,
	IABUnavailableError,
	policyNeedsIAB,
} from './libs/iab-unavailable-error';
export type { IABGateNeeds, IABVendorGateCheck } from './modules/gate-key';
export type { SnapshotAdapter } from './consent-kernel.model';
export type {
	WebViewConsentSource,
	WebViewConsentState,
} from './runtime/webview-consent-source';
export { webViewConsentSource } from './runtime/webview-consent-source';
