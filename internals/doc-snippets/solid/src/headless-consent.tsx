// #region docs:headless-consent title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

import { HeadlessBanner } from './headless-banner';

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider options={{ projectUrl: import.meta.env.VITE_INTH_PROJECT_URL }}>
		{props.children}
		<HeadlessBanner />
		{/* Your banner asks first. This one only draws the settings. */}
		<ConsentBanner showPrompt={false} />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:headless-consent
