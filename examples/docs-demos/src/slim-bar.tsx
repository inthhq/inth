// The same slot classes and CSS as the "Slim bar" code on the Banner designs
// page. That recipe is written for Svelte; the slot keys and the CSS are the
// same in React.
import { ConsentBanner } from '@inth/react';

import '../../../apps/storybook-svelte/src/docs-recipes/slim-bar.css';
import { mountDemo } from './demo';

mountDemo(ConsentBanner, {
	options: {
		theme: {
			slots: {
				consentBannerCard: 'slim-bar',
				consentBannerHeader: 'slim-bar__text',
			},
		},
	},
	// The recipe needs a bottom Banner, which the policy sets
	presentation: { container: { edge: 'bottom', type: 'banner' } },
});
