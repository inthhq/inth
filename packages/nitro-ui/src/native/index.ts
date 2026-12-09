/**
 * The bridge layer: the Nitro HybridObject lookup and the consent client built on it.
 */

export { createConsentClient, getConsentClient } from './create-consent-client';
export type {
	ConsentClient,
	IdentityTokenExpiredHandler,
	SnapshotEquality,
	SnapshotSelector,
} from './create-consent-client';
export { NativeBridgeError } from './native-bridge-error';
export { InthProtocolMismatchError } from './inth-protocol-mismatch-error';
export {
	getNativeAppLifecycle,
	getNativeInth,
	getNativeInthEvents,
	hasNativeInthSurface,
	NativeInthUnavailableError,
	normalizeNitroError,
} from './get-native-inth';
export type {
	AppLifecycleLike,
	NativeEventSubscription,
	NativeEventsLike,
	NativeInthModule,
	NativeInthTurboModule,
} from './get-native-inth';
export {
	closeConsentPresenter,
	onConsentPresenterOutcome,
	parseConsentPresenterOutcome,
	presentConsentPrompt,
	presentPreferences,
} from './presenter';
export type {
	ConsentPresenterOutcome,
	ConsentPresenterSession,
} from './presenter';
