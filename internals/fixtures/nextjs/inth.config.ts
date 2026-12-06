import { defineConsentConfig, manifest } from '@inth/nextjs';

import { scripts } from './lib/scripts';
import { testBackend } from './lib/test-backend';

/**
 * No `withConsentManifest` in `next.config.ts`: the server reads the
 * manifest at runtime through its cache, so the files that need this config
 * import it. The server reads `scripts` here too, so its first paint offers
 * the same categories as the browser.
 */
export default defineConsentConfig({
	projectUrl: 'https://your-project.inth.app',
	...testBackend('projectUrl'),
	mode: manifest(),
	routePrefix: '/api/inth',
	scripts,
});
