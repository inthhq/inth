import {
	connectConsentIntegration,
	settleAll,
} from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** The TikTok SDK functions supplied by the app. No vendor dependency is loaded. */
export interface TikTokAppEventsClient {
	/** Enable (`true`) or disable (`false`) TikTok App Events tracking. */
	setTrackingEnabled: (enabled: boolean) => void | Promise<void>;
	/** Turn TikTok Limited Data Use on (`true`) or off (`false`). */
	setLimitedDataUse: (limited: boolean) => void | Promise<void>;
	/** Optional callback controlling advertiser tracking / IDFA or AAID collection. */
	setAdvertiserTrackingEnabled?: (enabled: boolean) => void | Promise<void>;
}

/**
 * Keep TikTok Business SDK tracking, Limited Data Use and optional advertiser
 * tracking in sync with one native category.
 *
 * While the category is denied, pending or disconnected, the helper disables
 * tracking, turns off advertiser tracking when provided, and enables Limited
 * Data Use. When granted, it clears Limited Data Use first, enables advertiser
 * tracking when provided, and enables tracking last. Marketing is the default
 * category, as for the web's TikTok Pixel. On withdrawal every restricting call
 * runs even if one fails.
 *
 * Disable automatic tracking in native TikTok configuration so nothing fires
 * before JavaScript connects. App Tracking Transparency stays separate from
 * Inth consent.
 *
 * @param tiktok - App-owned wrapper around the TikTok Business SDK.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectTikTokAppEvents(tiktokClient, { onError: reportError });
 * await consent.ready;
 * ```
 */
export const connectTikTokAppEvents = (
	tiktok: TikTokAppEventsClient,
	options: AnalyticsIntegrationOptions
): ConsentIntegration => {
	const deny = async () => {
		await settleAll([
			() => tiktok.setTrackingEnabled(false),
			...(tiktok.setAdvertiserTrackingEnabled
				? [() => tiktok.setAdvertiserTrackingEnabled?.(false)]
				: []),
			() => tiktok.setLimitedDataUse(true),
		]);
		return false;
	};
	return connectConsentIntegration(
		options,
		async (isAllowed) => {
			if (!isAllowed()) {
				return deny();
			}
			await tiktok.setLimitedDataUse(false);
			if (!isAllowed()) {
				return deny();
			}
			if (tiktok.setAdvertiserTrackingEnabled) {
				await tiktok.setAdvertiserTrackingEnabled(true);
				if (!isAllowed()) {
					return deny();
				}
			}
			await tiktok.setTrackingEnabled(true);
			if (!isAllowed()) {
				return deny();
			}
			return true;
		},
		'marketing'
	);
};
