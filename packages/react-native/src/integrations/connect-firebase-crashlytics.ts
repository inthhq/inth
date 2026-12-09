import { connectConsentIntegration } from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The Firebase Crashlytics function supplied by the app. No vendor dependency is loaded. */
export interface FirebaseCrashlyticsClient {
	/** Call `setCrashlyticsCollectionEnabled`. */
	setCrashlyticsCollectionEnabled: (enabled: boolean) => void | Promise<void>;
}

/**
 * Keep Firebase Crashlytics collection in sync with one optional native
 * category.
 *
 * `connectFirebaseAnalytics` and the `firebaseAnalytics` automatic integration
 * do not gate Crashlytics. Disable Crashlytics auto-collection in native config
 * (`firebase.json`, `Info.plist`, `AndroidManifest.xml`) before startup, then
 * connect this helper. While the category is pending, denied or disconnected,
 * the helper passes `false`. When it is granted, it passes `true`.
 *
 * Measurement (`'analytics'`) is the default category. Teams that treat basic
 * crash reporting as `necessary` operational diagnostics do not need to gate
 * Crashlytics with this helper.
 *
 * @param crashlytics - App-owned wrapper around `@react-native-firebase/crashlytics`.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectFirebaseCrashlytics(
 *   {
 *     setCrashlyticsCollectionEnabled: (enabled) =>
 *       setCrashlyticsCollectionEnabled(getCrashlytics(), enabled),
 *   },
 *   { onError: reportError }
 * );
 * await consent.ready;
 * ```
 */
export const connectFirebaseCrashlytics = (
	crashlytics: FirebaseCrashlyticsClient,
	options: AnalyticsIntegrationOptions
): ConsentIntegration =>
	connectConsentIntegration(
		options,
		async (isAllowed) => {
			if (!isAllowed()) {
				await crashlytics.setCrashlyticsCollectionEnabled(false);
				return false;
			}
			await crashlytics.setCrashlyticsCollectionEnabled(true);
			if (!isAllowed()) {
				await crashlytics.setCrashlyticsCollectionEnabled(false);
				return false;
			}
			return true;
		},
		'analytics'
	);
