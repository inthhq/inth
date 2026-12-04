// #region docs:build-manifest-server-fn title="src/routes/__root.tsx"
// #hide docs
import { createConsentRoute } from '@inth/tanstack-start/api';
// #endhide docs
import { createConsentStateHandler } from '@inth/tanstack-start/server';
import { createServerFn } from '@tanstack/react-start';

import { scripts } from '../scripts';

// Reads the backend URL and the policy consentManifest() downloaded, and the
// categories of the scripts InthProvider loads.
const getConsentState = createServerFn({ method: 'GET' }).handler(
	createConsentStateHandler({ scripts })
);
// #endregion docs:build-manifest-server-fn

// Type-checks the route usage the build-manifest docs show as a fragment.
export { getConsentState };
export const consentRouteHandlers = createConsentRoute();
