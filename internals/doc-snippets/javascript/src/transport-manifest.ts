// #region docs:transport-manifest title="src/consent-client.ts"
import { createConsentClient, manifest } from '@inth/sdk';

// Fetch the backend's public manifest and resolve the policy in the browser.
// Saves still go to the backend. When the manifest is unavailable, the
// client asks the backend's /init instead.
export const client = createConsentClient({
	mode: manifest(),
	projectUrl: 'https://your-project.inth.app',
});
// #endregion docs:transport-manifest
