// #region docs:lib-scripts title="src/lib/scripts.ts"
import { posthog } from '@inth/integrations/posthog';

// The handle in `src/hooks.server.ts` and `InthProvider` both read these, so
// the server's banner offers the same categories as the browser's.
export const scripts = [
	posthog({
		id: 'phc_your_project_key',
		initOptions: { cookieless_mode: 'never' },
		loadMode: 'after-consent',
	}),
];
// #endregion docs:lib-scripts
