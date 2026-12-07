// #region docs:consent
import { posthog } from '@inth/integrations/posthog';
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/react';
import type { ReactNode } from 'react';

export function Consent({ children }: { children: ReactNode }) {
	return (
		<InthProvider
			options={{
				// Your Inth project URL, from VITE_INTH_PROJECT_URL in .env.local.
				projectUrl: import.meta.env.VITE_INTH_PROJECT_URL as string,
				scripts: [
					posthog({
						id: 'phc_your_project_key',
						initOptions: { cookieless_mode: 'never' },
						loadMode: 'after-consent',
					}),
				],
			}}
		>
			{children}
			<ConsentBanner />
			<footer>
				<PrivacyChoicesLink />
			</footer>
		</InthProvider>
	);
}
// #endregion docs:consent
