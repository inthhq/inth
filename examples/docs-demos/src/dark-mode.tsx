import { ConsentBanner } from '@inth/react';
import { useState } from 'react';

import { SettingsLink } from './backdrop';
import { mountDemo } from './demo';

/**
 * The site's own theme switch. It toggles `.dark` on <html>, and Inth,
 * with `colorScheme` unset, follows it.
 */
const ThemeSwitch = () => {
	const [dark, setDark] = useState(false);
	return (
		<button
			type="button"
			className="pp-link"
			aria-pressed={dark}
			onClick={() => {
				document.documentElement.classList.toggle('dark', !dark);
				setDark(!dark);
			}}
		>
			Dark mode
		</button>
	);
};

mountDemo(ConsentBanner, {
	page: {
		headerEnd: (
			<>
				<ThemeSwitch />
				<SettingsLink />
			</>
		),
	},
});
