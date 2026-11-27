/**
 * `@inth/react` — React adapter for the Inth policies consent session.
 *
 * Pattern:
 *   import { InthProvider, ConsentBanner, useConsent } from '@inth/react';
 *
 *   function App({ children }) {
 *     return (
 *       <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
 *         {children}
 *         <ConsentBanner />
 *       </InthProvider>
 *     );
 *   }
 *
 *   function MarketingScripts() {
 *     const allowed = useConsent('marketing');
 *     return allowed ? <GoogleTagManager /> : null;
 *   }
 */

export type {
	AllConsentNames,
	CategoryDecision,
	ClearOnRevocationConfig,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	HostedMode,
	HostedModeOptions,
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
	ResolvedOptOutLink,
	ResolvedOptOutState,
	SavePayload,
	SaveResult,
	Unsubscribe,
} from '@inth/sdk/engine';
export type {
	ExperimentArmName,
	ExperimentAssignment,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
} from '@inth/sdk/engine';
export type {
	FirstPaint,
	FirstPaintPayload,
	FirstPaintSurfaceData,
	PolicyPacksOptions,
} from '@inth/sdk/session';
export { hosted } from '@inth/sdk/modes';
export type {
	ConsentTesting,
	ReactTestingMode,
	TestingModeOptions,
} from './testing';
export type {
	ManifestModeOptions,
	ReactManifestMode,
} from './transports/manifest';
export type {
	ConsentBannerButton,
	ConsentBannerLayout,
	ConsentBannerProps,
} from './components/prompt';
export type { ConsentDialogProps } from './components/dialog/panel.model';
export type {
	OptOutConfirmationCompoundComponent,
	OptOutConfirmationDoneButtonProps,
	OptOutConfirmationOverlayProps,
	OptOutConfirmationPreferencesLinkProps,
	OptOutConfirmationProps,
	OptOutConfirmationRootProps,
} from './components/opt-out-confirmation';
export type { ConsentDialogLinkProps } from './components/panel-link';
export type { PrivacyChoicesLinkProps } from './components/privacy-choices-link';
export type {
	ConsentDialogTriggerProps,
	ConsentDialogTriggerToolbarAction,
	ConsentDialogTriggerToolbarPreferences,
	ConsentDialogTriggerToolbarProps,
	TriggerOrientation,
} from './components/panel-trigger';
export type {
	ConsentWidgetCompoundComponent,
	ConsentWidgetProps,
} from './components/preferences';
export type { ConsentGateProps, FrameProps } from './components/consent-gate';
export type {
	ConsentDraftHandle,
	ConsentDraftProviderProps,
	VendorDraftHandle,
} from './draft';
export type {
	EventDispatcher,
	EventProperties,
	UseEventDispatcherOptions,
} from './use-event-dispatcher';
export type {
	UseIframeBlockerOptions,
	UseNetworkBlockerOptions,
	UsePersistenceOptions,
	UseScriptLoaderOptions,
} from './module-hooks';
export type {
	ExternalRuntimeProviderOptions,
	ExternalRuntimeProviderProps,
	InthProviderCallbacks,
	InthProviderMode,
	InthProviderOptions,
	InthProviderProps,
	OwnedRuntimeProviderProps,
} from './provider';
export type { ConsentThemeProps } from './consent-theme';
export type { SessionControl } from './session/hooks';
export type { Theme } from './types/theme';
export type { ReactUIOptions } from './types/react-ui-options.model';

export type {
	BannerEdge,
	CardPosition,
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentPresentation,
	DrawerSide,
	PreferencesPresentation,
	PresentationAction,
	PromptPresentation,
	ResolvedConsentLayout,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';

// Values, one group per file; keeps unused groups out of esbuild's first chunk.
// oxlint-disable oxc/no-barrel-file -- The package entry; star exports keep unused groups out of esbuild's first chunk.
export * from './index-parts/consent-dialog';
export * from './index-parts/consent-banner';
export * from './index-parts/consent-dialog-link';
export * from './index-parts/privacy-choices-link';
export * from './index-parts/consent-dialog-trigger';
export * from './index-parts/consent-gate';
export * from './index-parts/frame';
export * from './index-parts/consent-draft-provider';
export * from './index-parts/use-event-dispatcher';
export * from './index-parts/use-translations';
export * from './index-parts/module-hooks';
export * from './index-parts/inth-provider';
export * from './index-parts/theme';
export * from './index-parts/hooks';
