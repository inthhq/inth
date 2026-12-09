import { connectConsentIntegration } from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The OneSignal function supplied by the app. No vendor dependency is loaded. */
export interface OneSignalClient {
	/** Call `OneSignal.setConsentGiven`. */
	setConsentGiven: (granted: boolean) => void | Promise<void>;
}

/**
 * Keep OneSignal's privacy consent state in sync with one optional native
 * category.
 *
 * Call `OneSignal.setConsentRequired(true)` before `OneSignal.initialize` so
 * OneSignal holds all network requests and device registration until consent is
 * granted. While the category is pending, denied or disconnected, the helper
 * passes `false`. When it is granted, it passes `true`. Marketing is the
 * default category; pass `'functionality'` when OneSignal delivers strictly
 * transactional or functional notifications. OS notification permission stays
 * separate from consent.
 *
 * @param oneSignal - App-owned wrapper around `react-native-onesignal`.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectOneSignal(
 *   { setConsentGiven: (granted) => OneSignal.setConsentGiven(granted) },
 *   { onError: reportError }
 * );
 * await consent.ready;
 * ```
 */
export const connectOneSignal = (
	oneSignal: OneSignalClient,
	options: AnalyticsIntegrationOptions
): ConsentIntegration =>
	connectConsentIntegration(
		options,
		async (isAllowed) => {
			if (!isAllowed()) {
				await oneSignal.setConsentGiven(false);
				return false;
			}
			await oneSignal.setConsentGiven(true);
			if (!isAllowed()) {
				await oneSignal.setConsentGiven(false);
				return false;
			}
			return true;
		},
		'marketing'
	);
