// #region docs:custom-dark-theme title="src/consent.tsx"
import {
	ConsentBanner,
	defineTheme,
	InthProvider,
	PrivacyChoicesLink,
} from '@inth/solid';
import type { JSX } from '@solidjs/web';

// Colors in `colors` stay in dark mode unless `dark` overrides them.
const theme = defineTheme({
	colors: { primary: '#2f6f4e', primaryHover: '#24563c', surface: '#fbf8f3' },
	dark: { primary: '#7fd1a8', primaryHover: '#9fdcbd', surface: '#1b1f1d' },
});

export const Consent = (props: { children: JSX.Element }) => (
	<InthProvider
		options={{
			// Follows the visitor's operating system setting.
			colorScheme: 'system',
			projectUrl: import.meta.env.VITE_INTH_PROJECT_URL,
			theme,
		}}
	>
		{props.children}
		<ConsentBanner />
		<footer>
			<PrivacyChoicesLink />
		</footer>
	</InthProvider>
);
// #endregion docs:custom-dark-theme
