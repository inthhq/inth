// #region docs:rn-rudderstack-integration title="rudderstack-consent.ts"
import { connectRudderStack } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	RudderStackCategoryMapping,
	RudderStackClient,
} from '@inth/react-native/integrations';

export const connectAppRudderStack = (
	rudderStack: RudderStackClient,
	categoryMapping: RudderStackCategoryMapping,
	onError: (error: unknown) => void
): ConsentIntegration =>
	connectRudderStack(rudderStack, { categoryMapping, onError });
// #endregion docs:rn-rudderstack-integration
