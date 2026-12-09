// #region docs:rn-tiktok-app-events-integration title="tiktok-app-events-consent.ts"
import { connectTikTokAppEvents } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	TikTokAppEventsClient,
} from '@inth/react-native/integrations';

export const connectAppTikTokAppEvents = (
	tiktok: TikTokAppEventsClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectTikTokAppEvents(tiktok, { onError });
// #endregion docs:rn-tiktok-app-events-integration
