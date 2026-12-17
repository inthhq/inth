import { useRuntimeConfig } from 'nitropack/runtime';

import manifest from '#inth/manifest-snapshot';

import { createLegacyConsentRoute } from './create-legacy-consent-route';
import { serverFetch } from './server-fetch.legacy';

export default createLegacyConsentRoute({
	fetch: serverFetch,
	manifest,
	useRuntimeConfig,
});
