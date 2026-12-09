// #region docs:rn-applovin-max-integration title="applovin-max-consent.ts"
import { connectAppLovinMax } from '@inth/react-native/integrations';
import type {
	AppLovinMaxClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppAppLovinMax = (
	applovin: AppLovinMaxClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectAppLovinMax(applovin, { onError });
// #endregion docs:rn-applovin-max-integration
