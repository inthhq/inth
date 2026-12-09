/**
 * `@inth/nitro-ui/advanced`: low-level bridge, client, selector, presenter
 * parser, and tracking journey helpers.
 *
 * Most apps only need `@inth/nitro-ui`. Import from here when building custom
 * native bridge adapters, selectors, or low-level tracking orchestration.
 *
 * @packageDocumentation
 */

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
export {
	denyAllSnapshot,
	INVALID_NATIVE_SNAPSHOT_CODE,
} from '../lib/deny-all-snapshot';
export {
	createConsentClient,
	getConsentClient,
	getNativeAppLifecycle,
	getNativeInth,
	getNativeInthEvents,
	hasNativeInthSurface,
	normalizeNitroError,
	parseConsentPresenterOutcome,
} from '../native';
export type {
	AppLifecycleLike,
	ConsentClient,
	NativeEventSubscription,
	NativeEventsLike,
	NativeInthModule,
	NativeInthTurboModule,
	SnapshotEquality,
	SnapshotSelector,
} from '../native';
export { ConsentClientContext, useConsentClient } from '../provider';
export type {
	InthEventSubscription,
	InthNitro as InthNitroSpec,
} from '../specs/InthNitro.nitro';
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
export type {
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
} from '../components';
