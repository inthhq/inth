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
 * @param tiktok - App-owned wrapper around the TikTok Business SDK.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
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
