// The same file as the "Headless bar" code on the Banner designs page.
import { ConsentBanner } from '@inth/react';

import { CookieBar } from '../../../apps/storybook-react/src/docs-recipes/headless-bar';
import { mountDemo } from './demo';

// Preferences reopens the stock banner on its settings, with no prompt.
const HeadlessBar = () => (
	<>
		<CookieBar />
		<ConsentBanner showPrompt={false} />
	</>
);

mountDemo(HeadlessBar);
