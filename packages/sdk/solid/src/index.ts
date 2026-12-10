/**
 * `@inth/solid`: Solid components and hooks for the Inth policies consent
 * session.
 *
 * @example
 * ```tsx
 * import { InthProvider, useConsent } from '@inth/solid';
 *
 * function App(props) {
 *   return (
 *     <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
 *       {props.children}
 *     </InthProvider>
 *   );
 * }
 *
 * function MarketingScripts() {
 *   const allowed = useConsent('marketing');
 *   return <Show when={allowed()}><GoogleTagManager /></Show>;
 * }
 * ```
 */
// oxlint-disable oxc/no-barrel-file -- The package entry.
export type {
	AllConsentNames,
	BannerEdge,
	CardPosition,
	CategoryDecision,
	ClearOnRevocationConfig,
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentKernel,
	ConsentPresentation,
	ConsentSnapshot,
	ConsentState,
	DrawerSide,
	ExperimentArmName,
	ExperimentAssignment,
	KernelConfig,
	KernelEvent,
	KernelOverrides,
	KernelUser,
	Listener,
	OptOutLinkIcon,
	OptOutLinkVariant,
	OptOutLocalAct,
	OptOutLock,
	OptOutReceipt,
	OptOutReceiptData,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutResult,
	OptOutState,
	OptOutVia,
	PreferencesPresentation,
	PresentationAction,
	PromptPresentation,
	ResolvedConsentLayout,
	ResolvedConsentPresentation,
	ResolvedOptOutLink,
	ResolvedOptOutState,
	SavePayload,
	SaveResult,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
	Unsubscribe,
} from '@inth/sdk/engine';
export { hosted, type HostedMode } from '@inth/sdk/modes';
export { policies, type PoliciesOptions } from '@inth/sdk/session';
export { defineTheme, type Theme } from '@inth/sdk/ui/theme';
export { useConsentTextDirection } from './component-hooks/use-consent-text-direction';
export { useTranslations } from './component-hooks/use-translations';
export {
	ConsentGate,
	type ConsentGateCompoundComponent,
	type ConsentGateProps,
} from './components/consent-gate';
export {
	OptOutConfirmation,
	type OptOutConfirmationCompoundComponent,
	type OptOutConfirmationDoneButtonProps,
	type OptOutConfirmationOverlayProps,
	type OptOutConfirmationPreferencesLinkProps,
	type OptOutConfirmationProps,
	type OptOutConfirmationRootProps,
} from './components/opt-out-confirmation';
export {
	ConsentBannerTrigger,
	ConsentBannerTriggerToolbar,
	type ConsentBannerTriggerProps,
	type ConsentBannerTriggerToolbarAction,
	type ConsentBannerTriggerToolbarPreferences,
	type ConsentBannerTriggerToolbarProps,
	type TriggerOrientation,
} from './components/panel-trigger';
export {
	ConsentWidget,
	type ConsentWidgetCompoundComponent,
	type ConsentWidgetProps,
} from './components/preferences';
export {
	NoticeAtCollectionLink,
	type NoticeAtCollectionLinkProps,
	PrivacyChoicesLink,
	type PrivacyChoicesLinkProps,
} from './components/privacy-choices-link';
export {
	ConsentBanner,
	type ConsentBannerButton,
	type ConsentBannerLayout,
	type ConsentBannerProps,
} from './components/prompt/prompt';
export { ConsentActions, type ConsentActionsProps } from './components/actions';
export {
	ConsentBrandingIcon,
	type ConsentBrandingIconProps,
} from './components/branding-icon';
export { ConsentButton, type ConsentButtonProps } from './components/button';
export { ConsentLink, type ConsentLinkProps } from './components/link';
export { ConsentSwitch, type ConsentSwitchProps } from './components/switch';
export { ConsentTag, type ConsentTagProps } from './components/tag';
export { ConsentTheme, type ConsentThemeProps } from './consent-theme';
export {
	ConsentDraftProvider,
	useConsentDraft,
	useVendorDraft,
	type ConsentDraftHandle,
	type ConsentDraftProviderProps,
	type VendorDraftHandle,
} from './draft';
export * from './hooks';
export { useColorScheme, type ColorScheme } from './hooks/use-color-scheme';
export { useFocusTrap } from './hooks/use-focus-trap';
export { useReducedMotion } from './hooks/use-reduced-motion';
export { useScrollLock } from './hooks/use-scroll-lock';
export {
	useIframeBlocker,
	useNetworkBlocker,
	usePersistence,
	useScriptLoader,
	type BlockedRequestInfo,
	type IframeBlockerHandle,
	type NetworkBlockerHandle,
	type NetworkBlockerRule,
	type PersistenceHandle,
	type PersistenceOptions,
	type ScriptLoaderDebugEvent,
	type ScriptLoaderHandle,
	type UseIframeBlockerOptions,
	type UsePersistenceOptions,
	type UseScriptLoaderOptions,
} from './module-hooks';
export {
	InthProvider,
	type ExternalRuntimeProviderOptions,
	type ExternalRuntimeProviderProps,
	type InthProviderConfig,
	type InthProviderMode,
	type InthProviderOptions,
	type InthProviderProps,
	type OwnedRuntimeProviderProps,
} from './provider';
export type { ConsentConfig } from './runtime/config';
export {
	generateTokensCSS,
	TOKENS_STYLE_ID,
	type TokensCSSOptions,
} from './runtime/theme-tokens.model';
export {
	manifest,
	type ManifestModeOptions,
	type SolidConsentMode,
	type SolidManifestMode,
} from './runtime/modes.model';
export type {
	SessionSource,
	SessionSurface,
	SolidConsentSession,
} from './runtime/session-surface';
export type {
	RuntimeConsentConfig,
	UseNetworkBlockerOptions,
} from './runtime/solid-consent-context.model';
export type { ConsentTesting, TestingModeOptions } from './testing';
export type {
	SolidComponentSlots,
	SolidSlotProps,
} from './types/solid-slots.model';
export type { SolidUIOptions } from './types/solid-ui-options.model';
export {
	useEventDispatcher,
	type EventDispatcher,
	type EventProperties,
	type UseEventDispatcherOptions,
} from './use-event-dispatcher';
export type { MaybeAccessor } from './utils/accessors';
