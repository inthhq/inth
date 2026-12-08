// #region docs:custom-locale-consent title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

export const Consent = (props: { children: JSX.Element; locale: string }) => (
	<InthProvider
		options={{
			// Read `props.locale` here, not in a destructured variable, so a
			// change reaches the provider.
			overrides: { language: props.locale },
			projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
		}}
	>
		{props.children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:custom-locale-consent
