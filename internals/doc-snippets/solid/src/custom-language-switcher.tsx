// #region docs:custom-language-switcher title="src/language-switcher.tsx"
import { useOverrides, useSetLanguage } from '@inth/solid';
import { For } from 'solid-js';

const languages = [
	{ code: 'en', label: 'English' },
	{ code: 'de', label: 'Deutsch' },
];

export const LanguageSwitcher = () => {
	const setLanguage = useSetLanguage();
	const overrides = useOverrides();

	return (
		<For each={languages}>
			{(language) => (
				<button
					type="button"
					// Unset until a language is chosen here or in `overrides`.
					aria-pressed={
						overrides().language === language.code ? 'true' : 'false'
					}
					onClick={() => setLanguage(language.code)}
				>
					{language.label}
				</button>
			)}
		</For>
	);
};
// #endregion docs:custom-language-switcher
