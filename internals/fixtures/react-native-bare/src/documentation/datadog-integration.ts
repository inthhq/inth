// #region docs:rn-datadog-integration title="datadog-consent.ts"
import { connectDatadog } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	DatadogClient,
} from '@inth/react-native/integrations';

export const connectAppDatadog = (
	datadog: DatadogClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectDatadog(datadog, { onError });
// #endregion docs:rn-datadog-integration
