/**
 * Languages supported by the unified SDK playground, including long-copy
 * European languages, CJK, and RTL scripts (Arabic & Hebrew). Stock UI chrome
 * and purpose descriptions come from `@inth/policy-packs/templates`
 * (`stockTemplateSet`), while site-specific first-layer copy lives here.
 */
export type LanguageCode = 'en' | 'de' | 'es' | 'fr' | 'ja' | 'ar' | 'he';

export interface PlaygroundLanguage {
	code: LanguageCode;
	label: string;
	shortLabel: string;
	dir: 'ltr' | 'rtl';
	title: string;
	bodyPrefix: string;
	bodySuffix: string;
	noOptionalTools: string;
}

export const PLAYGROUND_LANGUAGES: readonly PlaygroundLanguage[] = [
	{
		bodyPrefix: 'We use optional tools',
		bodySuffix: 'You can change your choices at any time.',
		code: 'en',
		dir: 'ltr',
		label: 'English (EN)',
		noOptionalTools: 'This site uses no optional tools.',
		shortLabel: 'EN',
		title: 'Your privacy on Acme Outdoor',
	},
	{
		bodyPrefix:
			'Wir verwenden optionale Dienste für Analyse, Werbung und eingebettete Inhalte auf dieser Website',
		bodySuffix:
			'Sie können Ihre Datenschutzeinstellungen jederzeit anpassen oder widerrufen.',
		code: 'de',
		dir: 'ltr',
		label: 'Deutsch (DE)',
		noOptionalTools: 'Diese Website verwendet keine optionalen Dienste.',
		shortLabel: 'DE',
		title: 'Ihre Privatsphäre bei Acme Outdoor',
	},
	{
		bodyPrefix:
			'Utilizamos herramientas opcionales para medición, publicidad y funciones integradas en este sitio',
		bodySuffix: 'Puede cambiar sus preferencias en cualquier momento.',
		code: 'es',
		dir: 'ltr',
		label: 'Español (ES)',
		noOptionalTools: 'Este sitio no utiliza herramientas opcionales.',
		shortLabel: 'ES',
		title: 'Tu privacidad en Acme Outdoor',
	},
	{
		bodyPrefix:
			'Nous utilisons des outils optionnels pour la mesure d’audience, la publicité et les contenus intégrés',
		bodySuffix: 'Vous pouvez modifier vos choix à tout moment.',
		code: 'fr',
		dir: 'ltr',
		label: 'Français (FR)',
		noOptionalTools: 'Ce site n’utilise aucun outil optionnel.',
		shortLabel: 'FR',
		title: 'Votre vie privée sur Acme Outdoor',
	},
	{
		bodyPrefix:
			'当サイトでは、アクセス解析、広告配信、埋め込み機能のために任意のツールを使用しています',
		bodySuffix: '設定はいつでも変更できます。',
		code: 'ja',
		dir: 'ltr',
		label: '日本語 (JA)',
		noOptionalTools: '当サイトでは任意のツールを使用していません。',
		shortLabel: 'JA',
		title: 'Acme Outdoor のプライバシー設定',
	},
	{
		bodyPrefix:
			'نستخدم أدوات اختيارية للتحليلات والإعلانات والمحتوى المضمّن على هذا الموقع',
		bodySuffix: 'يمكنك تغيير اختياراتك في أي وقت.',
		code: 'ar',
		dir: 'rtl',
		label: 'العربية (AR · RTL)',
		noOptionalTools: 'لا يستخدم هذا الموقع أي أدوات اختيارية.',
		shortLabel: 'AR (RTL)',
		title: 'خصوصيتك على Acme Outdoor',
	},
	{
		bodyPrefix:
			'אנו משתמשים בכלים אופציונליים לצורך מדידה, פרסום ותוכן מוטמע באתר זה',
		bodySuffix: 'ניתן לשנות את הבחירות שלך בכל עת.',
		code: 'he',
		dir: 'rtl',
		label: 'עברית (HE · RTL)',
		noOptionalTools: 'אתר זה אינו משתמש בכלים אופציונליים.',
		shortLabel: 'HE (RTL)',
		title: 'הפרטיות שלך ב-Acme Outdoor',
	},
];

export const LANGUAGE_CODES: readonly LanguageCode[] = PLAYGROUND_LANGUAGES.map(
	(lang) => lang.code
);

export const languageByCode = (
	code: string | null | undefined
): PlaygroundLanguage => {
	const found =
		PLAYGROUND_LANGUAGES.find((lang) => lang.code === code) ??
		PLAYGROUND_LANGUAGES[0];
	if (!found) {
		throw new Error('PLAYGROUND_LANGUAGES must not be empty');
	}
	return found;
};

export const isRtlLanguage = (code: string | null | undefined): boolean =>
	languageByCode(code).dir === 'rtl';
