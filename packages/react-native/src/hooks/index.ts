/**
 * The headless read and write surface for React Native consent.
 *
 * Everything here reads the native snapshot or forwards an action. Nothing in
 * this folder renders anything, and nothing in it holds consent state.
 */

export { useInthBootstrap } from './use-inth-bootstrap';
export { useGPPString } from './use-gpp-string';
export { useSnapshot } from './use-snapshot';
export {
	useConsentActions,
	useDismissNotice,
	useIdentify,
	useSaveConsents,
	useSetOverrides,
} from './use-consent-actions';
export { useConsentDecision } from './use-consent-decision';
export type {
	ConsentActions,
	SaveConsentsInput,
	SaveConsentsOptions,
} from './use-consent-actions';
export {
	useConsentSession,
	useContinue,
	useControl,
	useEnvelope,
	useHas,
	useSessionText,
} from './use-consent-session';
export type { ConsentControl, ContinueOptions } from './use-consent-session';
export { useConsentSelector } from './use-consent-selector';
export { useConsentStatus } from './use-consent-status';
export { useIsTrackingAllowed } from '../tracking/use-is-tracking-allowed';
export { useTrackingAuthorization } from '../tracking/use-tracking-authorization';
export { useTrackingRequest } from '../tracking/use-tracking-request';
export type {
	TrackingRequest,
	TrackingRequestPreferences,
	UseTrackingRequestOptions,
} from '../tracking/use-tracking-request';
export { useConsentSafeArea } from './use-consent-safe-area';
export type { ConsentSafeArea } from './use-consent-safe-area';
export { useConsent } from './use-consent';
export { useConsentEvents } from './use-consent-events';
export { useOptIn, useOptOut, useOptOutState } from './use-opt-out';
export {
	useAdTechProviderAllowed,
	useCodeVendors,
	useIABVendorAllowed,
	useSetAge,
} from './use-gates';
export type { CodeVendorsHandle } from './use-gates';
export type { ConsentEventHandlers } from './use-consent-events';
export {
	useAdTechProviderConsent,
	useIAB,
	useIABEnabled,
	useIABSnapshot,
	usePurposeConsent,
	useSpecialFeatureOptIn,
	useTCString,
	useVendorConsent,
} from './use-iab';
export type { IABDraftHandle } from './use-iab';
