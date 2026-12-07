export type {
	AllConsentNames,
	ConsentState,
	HasCondition,
	HasTarget,
	KernelActiveUI,
	KernelConfig,
	OptOutResult,
	PresentationAction,
} from '@inth/sdk/engine';
export { resolveIABCopy } from '@inth/sdk/engine';
export type { ResolvedIABCopy } from '@inth/sdk/engine';
export { policies } from '@inth/sdk/session';
export type { PoliciesOptions } from '@inth/sdk/session';
export { focusTrap } from './actions/focus-trap';
export { portal } from './actions/portal';
export { scrollLock } from './actions/scroll-lock';
export { default as InlineLegalLinks } from './components/inline-legal-links.svelte';
export type {
	ConsentManagerState,
	HeadlessConsentSurfaceState,
	SvelteIABState,
} from './consent-context.model';
export {
	getConsentKernel,
	getConsentManager,
	getConsentStore,
	getHeadlessConsent,
	getIAB,
	getSnapshot,
} from './get-headless-consent';
export {
	getConsentSession,
	setConsentSession,
	type ConsentSessionStore,
	type SessionControl,
	type SvelteConsentSession,
} from './session.svelte';
export {
	getEventDispatcher,
	type EventDispatcher,
	type EventProperties,
	type GetEventDispatcherOptions,
} from './get-event-dispatcher';
export {
	type HeadlessIABVendorId,
	type ProcessedFeature,
	type ProcessedGVLData,
	type ProcessedPurpose,
	type ProcessedSpecialFeature,
	type ProcessedStack,
	type ProcessedVendor,
	processGVLForDialog,
	resolveIABBannerSummary,
} from '@inth/sdk/iab/headless';
export type { ConsentManagerOptions } from './manager-options.model';
