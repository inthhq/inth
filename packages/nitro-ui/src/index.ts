/**
 * `@inth/nitro-ui` — NitroUI bindings for the Inth native consent cores.
 *
 * The consent kernel runs natively: Swift on iOS (`InthCore`, `InthApple`,
 * `InthConsentUI`), Kotlin on Android (`inth-core`, `inth-android`,
 * `inth-consent-ui`), bridged via a Nitro v1 `HybridObject` (`InthNitro`).
 *
 * @example
 * ```tsx
 * import { InthProvider, useConsent } from '@inth/nitro-ui';
 *
 * function Analytics() {
 *     const allowed = useConsent('analytics');
 *     return allowed ? <VendorInit /> : null;
 * }
 * ```
 */

export {
	ConsentBanner,
	ConsentDialog,
	ConsentPreferences,
	OptOutConfirmation,
	PrivacyChoicesLink,
	consentColorsFor,
	createConsentTheme,
	defaultConsentTheme,
	resolveConsentColorScheme,
	useConsentThemeColors,
} from './components';
export type {
	ConsentBannerBrand,
	ConsentBannerProps,
	ConsentColorScheme,
	ConsentDialogProps,
	ConsentPreferencesProps,
	ConsentPresentation,
	ConsentTheme,
	ConsentThemeColors,
	ConsentThemeOptions,
	ConsentThemeRadius,
	ConsentThemeSpacing,
	ConsentThemeTypography,
	OptOutConfirmationProps,
	PrivacyChoicesLinkProps,
} from './components';
export { ConsentDraftProvider, useConsentDraft } from './draft';
export type {
	ConsentDraftHandle,
	ConsentDraftProviderProps,
	ConsentDraftState,
} from './draft';
export { ConsentGate, ConsentPrompt, ConsentReady } from './headless';
export type {
	ConsentGateProps,
	ConsentGateState,
	ConsentPromptProps,
	ConsentPromptState,
	ConsentReadyProps,
	ConsentReadyState,
} from './headless';
export {
	useAdTechProviderAllowed,
	useAdTechProviderConsent,
	useCodeVendors,
	useConsent,
	useConsentActions,
	useConsentDecision,
	useConsentEvents,
	useConsentSafeArea,
	useConsentSelector,
	useConsentStatus,
	useDismissNotice,
	useGPPString,
	useHas,
	useIAB,
	useIABEnabled,
	useIABSnapshot,
	useIABVendorAllowed,
	useIdentify,
	useInthBootstrap,
	useIsTrackingAllowed,
	useOptIn,
	useOptOut,
	useOptOutState,
	usePurposeConsent,
	useSaveConsents,
	useSetAge,
	useSetOverrides,
	useSnapshot,
	useSpecialFeatureOptIn,
	useTCString,
	useTrackingAuthorization,
	useTrackingRequest,
	useVendorConsent,
} from './hooks';
export type {
	CodeVendorsHandle,
	ConsentActions,
	ConsentEventHandlers,
	ConsentSafeArea,
	IABDraftHandle,
	SaveConsentsInput,
	SaveConsentsOptions,
	TrackingRequest,
	TrackingRequestPreferences,
	UseTrackingRequestOptions,
} from './hooks';
export type {
	ConsentDecision,
	ConsentStatus,
} from './lib/consent-selectors.model';
export {
	closeConsentPresenter,
	InthProtocolMismatchError,
	NativeBridgeError,
	NativeInthUnavailableError,
	onConsentPresenterOutcome,
	presentConsentPrompt,
	presentPreferences,
} from './native';
export type {
	ConsentPresenterOutcome,
	ConsentPresenterSession,
	IdentityTokenExpiredHandler,
} from './native';
export type {
	AllConsentNames,
	BootstrapPayload,
	ChoiceRecordedEvent,
	CodeVendor,
	CommitIntent,
	CommitResult,
	ConsentEventMap,
	ConsentSnapshot,
	ConsentState,
	IABLegalBasis,
	NativeOverridesInput,
	NativePresentation,
	OptInResult,
	OptionalConsentCategory,
	OptOutRequest,
	OptOutResult,
	OptOutState,
	PermissionsChangedEvent,
	SiteAge,
	SurfaceShownEvent,
	TrackingAuthorization,
} from './protocol';
export { InthProvider } from './provider';
export type {
	ConsentSafeAreaInsets,
	ConsentTrackingReprompt,
	ConsentTrackingRequest,
	InthProviderBaseProps,
	InthProviderPromptProps,
	InthProviderProps,
} from './provider';
export type { HasTarget } from './session/types';
export { useWebViewConsent } from './webview/use-webview-consent';
export type {
	UseWebViewConsentOptions,
	WebViewConsentMessageEvent,
	WebViewConsentProps,
	WebViewConsentTarget,
} from './webview/use-webview-consent';
