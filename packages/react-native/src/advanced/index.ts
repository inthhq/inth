/**
 * `@inth/react-native/advanced` — Low-level bridge, client, selector, tracking,
 * and theme plumbing for custom integrations, fixtures, and test harnesses.
 *
 * App code should import from `@inth/react-native` instead.
 *
 * @packageDocumentation
 */

export {
	CONSENT_APPEARANCES,
	CONSENT_COLOR_SCHEMES,
	CONSENT_FIRST_LAYERS,
	CONSENT_PRESENTATIONS,
	CONSENT_SAVE_PLACEMENTS,
	CONSENT_THEME_PARTS,
	consentColorsFor,
	isConsentThemePart,
	resolveConsentColorScheme,
	resolveConsentTypeRoles,
	useConsentStyles,
} from '../components';
export {
	categoryDecision,
	isCategoryAllowed,
	isConsentStatusEqual,
	isPromptOwed,
	isSnapshotReady,
	isStatusPromptOwed,
	selectConsentStatus,
	shallowEqual,
} from '../lib/consent-selectors.model';
export type {
	ConsentDecision,
	ConsentStatus,
} from '../lib/consent-selectors.model';
export {
	denyAllSnapshot,
	INVALID_NATIVE_SNAPSHOT_CODE,
} from '../lib/deny-all-snapshot';
export {
	createConsentClient,
	getConsentClient,
	getNativeInth,
	getNativeInthEvents,
	hasNativeInthSurface,
} from '../native';
export type {
	ConsentClient,
	NativeEventSubscription,
	NativeEventsLike,
	NativeInthTurboModule,
	SnapshotEquality,
	SnapshotSelector,
} from '../native';
export { parseConsentPresenterOutcome } from '../native/presenter';
export type {
	ConsentPresenterOutcome,
	ConsentPresenterSession,
} from '../native/presenter';
export { ConsentClientContext, useConsentClient } from '../provider';
export type { Spec as NativeInthSpec } from '../specs/NativeInth';
export {
	DEFAULT_TRACKING_CATEGORIES,
	isAdditionalInformationPause,
	MAX_TRACKING_REQUEST_TURNS,
	mayAskPlatformAgain,
} from '../tracking/tracking-journey.model';
export {
	isPlatformTrackingSatisfied,
	isTrackingPermitted,
} from '../tracking/tracking-permission.model';
