// #region docs:consent
import { posthog } from '@inth/integrations/posthog';
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			scripts: [
				posthog({
					id: 'phc_your_project_key',
					initOptions: { cookieless_mode: 'never' },
					loadMode: 'after-consent',
				}),
			],
		}}
	>
		{props.children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:consent
