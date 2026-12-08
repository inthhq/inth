// #region docs:custom-theme title="src/consent.tsx"
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/solid';
import type { JSX } from '@solidjs/web';

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			// Adds a class to the banner card, next to the stock one.
			components: {
				banner: { card: { class: 'brand-consent-card' } },
			},
			projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
			// CSS variable names without the leading `--`.
			tokens: {
				'inth-primary': '#6943a3',
				'inth-primary-hover': '#533285',
				'inth-radius-lg': '18px',
				'inth-text-on-primary': '#ffffff',
			},
		}}
	>
		{props.children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:custom-theme
