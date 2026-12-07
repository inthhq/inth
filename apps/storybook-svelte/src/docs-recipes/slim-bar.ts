// #region docs:slim-bar title="src/lib/consent-options.ts"
import type { ConsentManagerOptions } from '@inth/svelte';

import './slim-bar.css';

/**
 * Spread into the options you pass to `InthProvider`. Set the banner container
 * to a bottom Banner in your policy in the Inth Dashboard; these slot classes
 * place its copy and actions on one row.
 */
export const slimBar = {
	theme: {
		slots: {
			consentBannerCard: 'slim-bar',
			consentBannerHeader: 'slim-bar__text',
		},
	},
} satisfies Partial<ConsentManagerOptions>;
// #endregion docs:slim-bar
