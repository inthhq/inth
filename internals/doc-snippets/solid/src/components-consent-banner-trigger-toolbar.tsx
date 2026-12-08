// #region docs:components-consent-banner-trigger-toolbar title="src/site-toolbar.tsx"
import { ConsentBannerTriggerToolbar } from '@inth/solid';
import { createSignal } from 'solid-js';

export const SiteToolbar = () => {
	const [dark, setDark] = createSignal(false);
	const toggleTheme = () => {
		const next = !dark();
		setDark(next);
		document.documentElement.classList.toggle('dark', next);
	};

	return (
		<ConsentBannerTriggerToolbar
			showWhen="after-consent"
			preferences={{ icon: 'fingerprint' }}
			actions={[
				{
					icon: <span>{dark() ? '☀' : '☾'}</span>,
					id: 'theme',
					label: dark() ? 'Switch to light theme' : 'Switch to dark theme',
					onSelect: toggleTheme,
					pressed: dark(),
				},
			]}
		/>
	);
};
// #endregion docs:components-consent-banner-trigger-toolbar
