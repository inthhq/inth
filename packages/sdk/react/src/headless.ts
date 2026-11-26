/**
 * `@inth/react/headless` — hooks for building your own consent UI on the
 * kernel, without the prebuilt components or their CSS.
 *
 * Pair with `InthProvider` from `@inth/react` (or `@inth/react/provider`).
 */

export {
	defaultTranslationConfig,
	detectBrowserLanguage,
	mergeTranslationConfigs,
	prepareTranslationConfig,
	resolveActionLabels,
	resolveOptOut,
	resolveOptOutCopy,
	resolveOptOutLink,
	resolveOptOutReceipt,
	resolveOptOutReceiptSentence,
	resolveOptOutState,
	resolvePreferenceControlLabels,
	resolvePromptCopy,
} from '@inth/sdk/engine';
export type {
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
	PreferenceControl,
	PresentationAction,
	PromptCopy,
	ResolvedOptOutLink,
	ResolvedOptOutState,
	ResolvedVendor,
} from '@inth/sdk/engine';
export {
	type ConsentLabels,
	useConsentLabels,
} from './component-hooks/use-consent-labels';
export { useConsentTextDirection } from './component-hooks/use-consent-text-direction';
export {
	type ConsentGateState,
	type UseConsentGateResult,
	useConsentGate,
} from './component-hooks/use-consent-gate';
export {
	type ConsentDialogTriggerVisibility,
	type UseConsentDialogTriggerOptions,
	type UseConsentDialogTriggerResult,
	useConsentDialogTrigger,
} from './component-hooks/use-panel-trigger';
export {
	type HeadlessConsentBannerAction,
	type HeadlessConsentBannerState,
	type HeadlessConsentDialogAction,
	type HeadlessConsentDialogState,
	type HeadlessConsentSurface,
	type HeadlessConsentSurfaceAction,
	type HeadlessConsentSurfaceState,
	type HeadlessConsentWriteAction,
	useHeadlessConsentUI,
} from './component-hooks/use-headless-consent-ui';
export { useTranslations } from './component-hooks/use-translations';
export { useVendorsListedUnder } from './component-hooks/use-vendors-listed-under';
export { useBannerCopy } from './components/prompt/use-banner-copy';
export {
	StreamedConsentSurface,
	type StreamedConsentSurfaceProps,
} from './components/shared/streamed-consent-surface';
export { useColorScheme } from './hooks/use-color-scheme';
export { useFocusTrap } from './hooks/use-focus-trap';
export { useIABPolicyGuard } from './hooks/use-iab-policy-guard';
export { useOptOut } from './hooks/use-opt-out';
export { useOptOutState } from './hooks/use-opt-out-state';
export { useScrollLock } from './hooks/use-scroll-lock';
export {
	type ReactConsentSession,
	type SessionSurface,
	useSessionSurface,
} from './context/session-surface-context';
export {
	ConsentSessionProvider,
	type ConsentSessionProviderProps,
} from './session/consent-session-provider';
export {
	useConsentSession,
	useControl,
	useEnvelope,
	useFirstLayer,
	useHas,
	useText,
} from './session/hooks';
// IAB headless hook lives on the `@inth/react/iab` subpath.
export type { ReactUIOptions } from './types/react-ui-options.model';
