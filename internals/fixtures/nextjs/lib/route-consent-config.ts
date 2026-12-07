import { defineConsentConfig } from '@inth/nextjs';

import { scripts } from './scripts';
import { testBackend } from './test-backend';

/**
 * Consent through the app's own route, `app/api/inth-route/[...inth]/route.ts`:
 * the browser asks it for the policy and sends its saves to it, so it only
 * ever talks to this origin. The route forwards the saves to the backend.
 */
export default defineConsentConfig({
	projectUrl: 'https://your-project.inth.app',
	...testBackend('projectUrl'),
	proxy: true,
	routePrefix: '/api/inth-route',
	scripts,
});
