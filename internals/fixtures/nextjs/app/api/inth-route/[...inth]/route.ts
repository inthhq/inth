import { createConsentRoute } from '@inth/nextjs/api';

import routeConsentConfig from '@/lib/route-consent-config';

// One catch-all route: `GET` answers the policy for this visitor's place,
// and the write methods forward saves to the backend.
export const { DELETE, GET, OPTIONS, PATCH, POST, PUT } = createConsentRoute({
	config: routeConsentConfig,
	proxy: true,
});
