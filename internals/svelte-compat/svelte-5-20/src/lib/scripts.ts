import { posthog } from '@inth/integrations/posthog';

// A script in a consent category, so Accept saves a category choice rather
// than only dismissing a notice. The handle and InthProvider both read it.
export const scripts = [
	posthog({
		id: 'phc_your_project_key',
		initOptions: { cookieless_mode: 'never' },
		loadMode: 'after-consent',
	}),
];
