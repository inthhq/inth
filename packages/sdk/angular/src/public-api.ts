/**
 * `@inth/angular`: cookie banner, consent dialog, preference center and
 * headless consent state for Angular 20 and later, running on the Inth
 * policies session.
 *
 * @packageDocumentation
 */

// core
export { provideInth } from './lib/core/provide-inth';
export { INTH_OPTIONS } from './lib/core/inth-options';
// Private (`ɵ`): TransferState and first-paint handoff used by `@inth/angular/ssr`.
export {
	SERVER_STATE_KEY as ɵINTH_SERVER_STATE,
	SERVER_STATE_GATE as ɵINTH_SERVER_STATE_GATE,
	ServerStateGate as ɵServerStateGate,
} from './lib/core/server-state-gate';
export {
	bootToFirstPaintPayload as ɵbootToFirstPaintPayload,
	toFirstPaintBoot as ɵtoFirstPaintBoot,
} from './lib/core/session-first-paint';
export type { SessionFirstPaintBoot as ɵSessionFirstPaintBoot } from './lib/core/session-first-paint';
export { resolveProjectUrl as ɵresolveProjectUrl } from './lib/core/session-contract';
export type {
	InthCallbacks,
	InthOptions,
	InthProviderOptions,
	InthResolvedOptions,
	InthRuntimeOptions,
	InthSharedOptions,
	NetworkBlockerOptions,
	PersistenceOptions,
	ProviderIABOptions,
	ScriptLoaderOptions,
} from './lib/core/inth-options';
export type {
	AngularManifestMode,
	AngularTestingMode,
	AngularTestingModeOptions,
	InthMode,
	ManifestModeOptions,
} from './lib/core/session-contract';
export { ConsentManager } from './lib/core/consent-manager';
export type {
	AngularIABState,
	ConsentDraftState,
	SaveType,
} from './lib/core/consent-manager';
export { HeadlessConsent } from './lib/core/headless-consent';
export type {
	HeadlessConsentAction,
	HeadlessConsentSurfaceState,
} from './lib/core/headless-consent';
export {
	CONSENT_SESSION,
	ConsentSession,
	provideConsentSession,
} from './lib/shared';
export type { AngularConsentSession, SessionControl } from './lib/shared';
export { ConsentTheme } from './lib/core/consent-theme';
export { ConsentStyles, SURFACE_SCOPES } from './lib/core/consent-styles';
export type { SurfaceStyleSheet } from './lib/core/consent-styles';
// Private (`ɵ`): the stock surfaces' stylesheets, for `@inth/angular/*`.
export {
	CONSENT_GATE_SHEETS as ɵCONSENT_GATE_SHEETS,
	PARTS_SHEETS as ɵPARTS_SHEETS,
	TRIGGER_SHEETS as ɵTRIGGER_SHEETS,
} from './lib/core/consent-styles';
export { whenIABReady } from './lib/core/lazy-create-iab';
// Private (`ɵ`): dialog prefetch shared by the banner, trigger, links and
// the IAB dialog, and the idle boundary it waits for.
export {
	holdIdleDialogWarming as ɵholdIdleDialogWarming,
	registerDialogWarmer as ɵregisterDialogWarmer,
	warmDialog as ɵwarmDialog,
	whenPageIdle as ɵwhenPageIdle,
} from './lib/core/warm-dialog';
export type { DialogPreload } from './lib/core/warm-dialog';
export { manifest } from './lib/core/provide-mode-transports';
export { createConsentRuntime } from './lib/core/create-owned-runtime';
export { hosted, type HostedMode } from '@inth/sdk/modes';
export {
	firstPaintForRequest,
	firstPaintHas,
	policies,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
export type {
	ClientPolicy,
	FirstPaint,
	FirstPaintOptions,
	PoliciesOptions,
	ReadVerifiedStateOptions,
	SessionGateResult,
	SessionView,
	VerifiedState,
} from '@inth/sdk/session';
export { defaultTranslationConfig } from '@inth/sdk/surface-state';
export {
	detectBrowserLanguage,
	mergeTranslationConfigs,
	prepareTranslationConfig,
} from '@inth/sdk/translations';
export {
	resolveActionLabels,
	resolveOptOutLink,
	resolvePreferenceControlLabels,
} from '@inth/sdk/surface-state';

export type {
	ActiveUI,
	AllConsentNames,
	ClearOnRevocationConfig,
	ConsentKernel,
	ConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	ConsentType,
	GlobalVendorList,
	HasCondition,
	HasTarget,
	I18nConfig,
	KernelActiveUI,
	KernelBranding,
	KernelConfig,
	KernelEvent,
	KernelIABState,
	KernelOverrides,
	KernelTranslations,
	KernelUser,
	LegalLinks,
	LocationResponse,
	NonIABVendor,
	OptOutLinkIcon,
	OptOutLinkVariant,
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutResult,
	OptOutRight,
	OptOutState,
	OptOutVia,
	PresentationAction,
	ResolvedOptOutLink,
	SaveResult,
	Translations,
	VendorChoice,
} from '@inth/sdk/engine';
export type {
	ConsentRuntime,
	ConsentRuntimeIABFactory,
	ConsentRuntimeIABHandle,
	ConsentRuntimeOptions,
} from '@inth/sdk/runtime';
export type {
	ColorTokens,
	ComponentSlots,
	MotionTokens,
	RadiusTokens,
	ShadowTokens,
	SlotStyle,
	SpacingTokens,
	Theme,
	TypographyTokens,
} from '@inth/sdk/ui/theme';

// directives
export { IfConsent } from './lib/core/if-consent';
export type { IfConsentContext } from './lib/core/if-consent';
export { FocusTrap } from './lib/overlay/focus-trap';
export type { FocusTrapParams } from './lib/overlay/focus-trap';
export { ScrollLock } from './lib/overlay/scroll-lock';
export { Portal } from './lib/overlay/portal';

// banner
export { ConsentButton } from './lib/shared';
export type {
	ConsentButtonAction,
	ConsentButtonMode,
	ConsentButtonSize,
	ConsentButtonVariant,
} from './lib/shared';
export { ConsentBanner } from './lib/prompt';
export type { ConsentBannerButton, ConsentBannerLayout } from './lib/prompt';
export { OptOutConfirmation } from './lib/opt-out-confirmation/opt-out-confirmation';

// links
export { NoticeAtCollectionLink } from './lib/dialog/notice-at-collection-link';
export { PrivacyChoicesLink } from './lib/dialog/privacy-choices-link';

// Private (`ɵ`): building blocks shared across `@inth/angular/*` secondary entry points.
export { bannerVisibility as ɵbannerVisibility } from './lib/shared/banner-visibility';
export type { BannerVisibility as ɵBannerVisibility } from './lib/shared/banner-visibility';
export { Overlay as ɵOverlay } from './lib/overlay/overlay';
export {
	focusInitially as ɵfocusInitially,
	InitialFocus as ɵInitialFocus,
	returnFocusAfterDialog as ɵreturnFocusAfterDialog,
} from './lib/overlay/initial-focus';
export { SURFACE_CLOSED as ɵSURFACE_CLOSED } from './lib/core/surface-closed';
export { focusBlocking as ɵfocusBlocking } from './lib/core/focus-blocking';
export { uniqueId as ɵuniqueId } from './lib/core/unique-id';
export { optionalBooleanAttribute as ɵoptionalBooleanAttribute } from './lib/core/optional-boolean';
export {
	NoStyleScope as ɵNoStyleScope,
	resolveNoStyle as ɵresolveNoStyle,
} from './lib/core/no-style-scope';
export {
	appendControlLabel as ɵappendControlLabel,
	BrandMarkIcon as ɵBrandMarkIcon,
	Branding as ɵBranding,
	InlineLegalLinks as ɵInlineLegalLinks,
	PolicyActions as ɵPolicyActions,
	PrivacyChoicesIcon as ɵPrivacyChoicesIcon,
	SESSION_BINDER as ɵSESSION_BINDER,
	SESSION_LAYER as ɵSESSION_LAYER,
	SessionBinding as ɵSessionBinding,
} from './lib/shared';
export type { LegalLinkSelection as ɵLegalLinkSelection } from './lib/shared';

// Engine types the guides use; the helpers are in the `engine` entry.
export type {
	CategoryDecision,
	ExperimentArmName,
	ExperimentAssignment,
	ResolvedVendor,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
	Vendor,
} from '@inth/sdk/engine';
export { defineTheme, generateThemeCSS } from '@inth/sdk/ui/theme';
