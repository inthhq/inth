import '@inth/react/translations/ar';
import '@inth/react/translations/de';
import '@inth/react/translations/fr';
import '@inth/react/translations/he';
import { ConsentBanner, useSetLanguage } from '@inth/react';
import { useId, useState } from 'react';

import { mountDemo } from './demo';

const languages = [
	{ code: 'en', name: 'English' },
	{ code: 'de', name: 'Deutsch' },
	{ code: 'fr', name: 'Français' },
	{ code: 'ar', name: 'العربية' },
	{ code: 'he', name: 'עברית' },
];

/**
 * The site's language menu. Inth switches the banner's copy and, for
 * Arabic and Hebrew, its direction. React sets `dir` only, so the page sets
 * `lang` on <html> itself.
 */
const LanguageMenu = () => {
	const setLanguage = useSetLanguage();
	const [code, setCode] = useState('en');
	const id = useId();
	return (
		<span className="pp-header-end">
			<label
				htmlFor={id}
				className="pp-muted"
				style={{ fontSize: 13 }}
			>
				Language
			</label>
			<select
				id={id}
				className="pp-select"
				value={code}
				onChange={(event) => {
					const next = event.target.value;
					document.documentElement.lang = next;
					setLanguage(next);
					setCode(next);
				}}
			>
				{languages.map((language) => (
					<option
						key={language.code}
						value={language.code}
						lang={language.code}
					>
						{language.name}
					</option>
				))}
			</select>
		</span>
	);
};

mountDemo(ConsentBanner, {
	languages: languages.map((language) => language.code),
	page: { headerEnd: <LanguageMenu /> },
});
