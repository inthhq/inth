/**
 * `@inth/nitro-ui` — NitroUI bindings for the Inth native consent cores.
 *
 * The consent kernel runs natively: Swift on iOS (`InthCore`, `InthApple`,
 * `InthConsentUI`), Kotlin on Android (`inth-core`, `inth-android`,
 * `inth-consent-ui`), bridged via a Nitro v1 `HybridObject` (`InthNitro`).
 *
 * @example
 * ```tsx
 * import {
 *     InthProvider,
 *     useConsent,
 * } from '@inth/nitro-ui';
 *
 * function Analytics() {
 *     const allowed = useConsent('measurement');
 *     return allowed ? <VendorInit /> : null;
 * }
 * ```
 */

export {
	ConsentBanner,
	ConsentDialog,
	ConsentPreferences,
	consentColorsFor,
	createConsentTheme,
	defaultConsentTheme,
	resolveConsentColorScheme,
	useConsentThemeColors,
} from './components';
export type {
	ConsentBannerProps,
	ConsentColorScheme,
	ConsentDialogProps,
	ConsentIabDialogData,
	ConsentIabDisplayConsentRow,
	ConsentIabDisplayModel,
	ConsentIabDisplayRow,
	ConsentIabDisplayRowKind,
	ConsentIabDisplayStackRow,
	ConsentIabDisplayToggle,
	ConsentIabProcessedFeature,
	ConsentIabProcessedPurpose,
	ConsentIabProcessedSpecialFeature,
	ConsentIabProcessedStack,
	ConsentIabProcessedVendor,
	ConsentIabSelection,
	ConsentIabTab,
	ConsentIabVendorId,
	ConsentPreferencesProps,
	ConsentTheme,
	ConsentThemeColors,
	ConsentThemeOptions,
	ConsentThemeRadius,
	ConsentThemeSpacing,
	ConsentThemeTypography,
} from './components';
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
	useAdTechProviderConsent,
	useConsent,
	useConsentActions,
	useConsentDecision,
	useConsentSafeArea,
	useConsentSelector,
	useConsentSession,
	useConsentStatus,
	useContinue,
	useControl,
	useDismissNotice,
	useEnvelope,
	useGPPString,
	useHas,
	useIAB,
	useIABEnabled,
	useIABSnapshot,
	useIdentify,
	useInthBootstrap,
	useIsTrackingAllowed,
	usePurposeConsent,
	useSaveConsents,
	useSessionText,
	useSetOverrides,
	useSnapshot,
	useSpecialFeatureOptIn,
	useTCString,
	useTrackingAuthorization,
	useTrackingRequest,
	useVendorConsent,
} from './hooks';
export type {
	ConsentActions,
	ConsentControl,
	ConsentSafeArea,
	ContinueOptions,
	IABDraftHandle,
	SaveConsentsInput,
	SaveConsentsOptions,
	TrackingRequest,
	TrackingRequestPreferences,
	UseTrackingRequestOptions,
} from './hooks';
export type {
	ConsentSession,
	HasTarget,
	PressOptions,
	SessionGateResult,
} from './session/types';
export type { SessionSlotText, SessionText } from './session/session-text';
export { ConsentDraftProvider, useConsentDraft } from './draft';
export type {
	ConsentDraftHandle,
	ConsentDraftProviderProps,
	ConsentDraftState,
} from './draft';
export { useWebViewConsent } from './webview/use-webview-consent';
export type {
	UseWebViewConsentOptions,
	WebViewConsentMessageEvent,
	WebViewConsentProps,
	WebViewConsentTarget,
} from './webview/use-webview-consent';
export {
	DEFAULT_TRACKING_CATEGORIES,
	isAdditionalInformationPause,
	MAX_TRACKING_REQUEST_TURNS,
	mayAskPlatformAgain,
} from './tracking/tracking-journey.model';
export {
	denyAllSnapshot,
	INVALID_NATIVE_SNAPSHOT_CODE,
} from './lib/deny-all-snapshot';
export {
	isPlatformTrackingSatisfied,
	isTrackingPermitted,
} from './tracking/tracking-permission.model';
export {
	categoryDecision,
	isCategoryAllowed,
	isConsentStatusEqual,
	isPromptOwed,
	isSnapshotReady,
	isStatusPromptOwed,
	selectConsentStatus,
	shallowEqual,
} from './lib/consent-selectors.model';
export type {
	ConsentDecision,
	ConsentStatus,
} from './lib/consent-selectors.model';
export {
	closeConsentPresenter,
	createConsentClient,
	getConsentClient,
	getNativeAppLifecycle,
	getNativeInth,
	getNativeInthEvents,
	hasNativeInthSurface,
	InthProtocolMismatchError,
	NativeBridgeError,
	NativeInthUnavailableError,
	normalizeNitroError,
	onConsentPresenterOutcome,
	parseConsentPresenterOutcome,
	presentConsentPrompt,
	presentPreferences,
} from './native';
export type {
	AppLifecycleLike,
	ConsentClient,
	ConsentPresenterOutcome,
	ConsentPresenterSession,
	NativeEventSubscription,
	NativeEventsLike,
	NativeInthModule,
	NativeInthTurboModule,
	SnapshotEquality,
	SnapshotSelector,
} from './native';
export * from './protocol';
export {
	ConsentClientContext,
	InthProvider,
	useConsentClient,
} from './provider';
export type {
	ConsentSafeAreaInsets,
	ConsentTrackingReprompt,
	ConsentTrackingRequest,
	InthProviderBaseProps,
	InthProviderPromptProps,
	InthProviderProps,
} from './provider';
export type {
	InthEventSubscription,
	InthNitro as InthNitroSpec,
} from './specs/InthNitro.nitro';
