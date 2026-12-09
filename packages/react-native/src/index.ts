/**
 * `@inth/react-native` — React Native bindings for the Inth native consent
 * cores.
 *
 * The consent kernel runs natively: Swift on iOS, Kotlin on Android. This
 * package owns the boundary and nothing else. It reads the native snapshot,
 * forwards the subject's decisions, and renders what the core says. It does not
 * evaluate policy, store records, queue writes, or keep a second copy of consent
 * state in JavaScript.
 *
 * Three layers, top down:
 *
 * - {@link InthProvider} attaches to the native instance the app already booted,
 *   checks the protocol handshake, and presents the native consent prompt when
 *   one is owed (`autoPresent={false}` turns that off).
 * - The read hooks ({@link useSnapshot}, {@link useConsent},
 *   {@link useConsentDecision}, {@link useConsentStatus},
 *   {@link useConsentSelector}) subscribe to the slice a component reads, so a
 *   consent change rerenders only the components whose value moved.
 *   The action hooks ({@link useSaveConsents}, {@link useIdentify},
 *   {@link useSetOverrides}, {@link useDismissNotice},
 *   {@link useConsentActions}) forward decisions to the native core.
 * - The stock components (`ConsentBanner`, `ConsentPreferences`,
 *   `PrivacyChoicesLink`, `OptOutConfirmation`) and headless components
 *   (`ConsentGate`, `ConsentReady`, `ConsentPrompt`) render consent UI when you
 *   present it in JavaScript instead of native screens.
 *
 * Low-level bridge, selector, and protocol utilities live under
 * `@inth/react-native/advanced` and `@inth/react-native/protocol`.
 *
 * @example
 * ```tsx
 * import {
 *     InthProvider,
 *     useConsent,
 *     useSaveConsents,
 * } from '@inth/react-native';
 *
 * function Analytics() {
 *     const allowed = useConsent('analytics');
 *
 *     return allowed ? <VendorInit /> : null;
 * }
 * ```
 */

export {
	ConsentBanner,
	ConsentPreferences,
	OptOutConfirmation,
	PrivacyChoicesLink,
	createConsentTheme,
	defaultConsentTheme,
} from './components';
export type {
	ConsentAppearance,
	ConsentBannerProps,
	ConsentColorScheme,
	ConsentFirstLayer,
	ConsentFontName,
	ConsentNativeSlot,
	ConsentNativeSlotStyle,
	ConsentNativeThemeColors,
	ConsentPartStyles,
	ConsentPreferencesProps,
	ConsentPresentation,
	ConsentSavePlacement,
	ConsentStyles,
	ConsentTheme,
	ConsentThemeColorOptions,
	ConsentThemeColors,
	ConsentThemeMotion,
	ConsentThemeOptions,
	ConsentThemePart,
	ConsentThemeRadius,
	ConsentThemeSpacing,
	ConsentThemeTypography,
	ConsentTypeRoles,
	ConsentTypeStyle,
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
	InthProtocolMismatchError,
	NativeBridgeError,
	NativeInthUnavailableError,
} from './native';
export type {
	ConsentClient,
	IdentityTokenExpiredHandler,
	NativeEventSubscription,
	NativeEventsLike,
	NativeInthTurboModule,
	SnapshotEquality,
	SnapshotSelector,
} from './native';
export {
	closeConsentPresenter,
	onConsentPresenterOutcome,
	presentConsentPrompt,
	presentPreferences,
} from './native/presenter';
export type {
	ConsentPresenterOutcome,
	ConsentPresenterSession,
} from './native/presenter';
export type * from './protocol';
export { InthProvider } from './provider';
export type {
	ConsentSafeAreaInsets,
	ConsentTrackingReprompt,
	ConsentTrackingRequest,
	InthProviderBaseProps,
	InthProviderPromptProps,
	InthProviderProps,
} from './provider';
export type { ConsentSession } from './session/types';
export type { Spec as NativeInthSpec } from './specs/NativeInth';
export { useWebViewConsent } from './webview/use-webview-consent';
export type {
	UseWebViewConsentOptions,
	WebViewConsentMessageEvent,
	WebViewConsentProps,
	WebViewConsentTarget,
} from './webview/use-webview-consent';
