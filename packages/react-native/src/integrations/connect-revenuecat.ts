import { connectConsentIntegration } from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The RevenueCat functions supplied by the app. No vendor dependency is loaded. */
export interface RevenueCatClient {
	/**
	 * Collect device identifiers (and any partner attribution IDs your app
	 * forwards) via `Purchases.collectDeviceIdentifiers`.
	 */
	collectDeviceIdentifiers: () => void | Promise<void>;
	/**
	 * Clear device identifier and attribution subscriber attributes (such as
	 * `$idfa`, `$idfv`, `$gpsAdId` and `$androidId`) via `Purchases.setAttributes`.
	 */
	clearDeviceIdentifiers: () => void | Promise<void>;
}

/**
 * Gate RevenueCat device identifier collection and ad attribution attributes on
 * one optional native category while leaving core purchases ungated.
 *
 * Configure RevenueCat and keep purchases, entitlements and restore flows
 * running as `necessary`. While the category is denied or pending, the helper
 * calls `clearDeviceIdentifiers`. When it is granted, it calls
 * `collectDeviceIdentifiers`. Marketing is the default category; pass
 * `'analytics'` when device identifiers are used only for analytics. Call
 * `sync()` after `Purchases.logIn` or `Purchases.logOut`.
 *
 * @param revenueCat - App-owned wrapper around `react-native-purchases`.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectRevenueCat(revenueCatClient, { onError: reportError });
 * await consent.ready;
 * ```
 */
export const connectRevenueCat = (
	revenueCat: RevenueCatClient,
	options: AnalyticsIntegrationOptions
): ConsentIntegration =>
	connectConsentIntegration(
		options,
		async (isAllowed) => {
			if (!isAllowed()) {
				await revenueCat.clearDeviceIdentifiers();
				return false;
			}
			await revenueCat.collectDeviceIdentifiers();
			// An async collect call may finish after permission was withdrawn.
			if (!isAllowed()) {
				await revenueCat.clearDeviceIdentifiers();
				return false;
			}
			return true;
		},
		'marketing'
	);
