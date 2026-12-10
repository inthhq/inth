/**
 * Text direction from a BCP 47 language tag.
 *
 * Mirrors `packages/sdk/ui/src/utils/text-direction.ts` locally so NitroUI
 * stays independent of the web UI package.
 */

export type TextDirection = 'ltr' | 'rtl';

const RTL_LANGUAGES = new Set([
	'ar',
	'ckb',
	'dv',
	'fa',
	'he',
	'iw',
	'ji',
	'nqo',
	'ps',
	'sd',
	'syr',
	'ug',
	'ur',
	'yi',
]);

const RTL_SCRIPTS = new Set([
	'adlm',
	'arab',
	'aran',
	'armi',
	'avst',
	'chrs',
	'cprt',
	'elym',
	'gara',
	'hatr',
	'hebr',
	'hung',
	'khar',
	'lydi',
	'mand',
	'mani',
	'mend',
	'merc',
	'mero',
	'narb',
	'nbat',
	'nkoo',
	'orkh',
	'ougr',
	'palm',
	'phli',
	'phlp',
	'phlv',
	'phnx',
	'prti',
	'rohg',
	'samr',
	'sarb',
	'sidt',
	'sogd',
	'sogo',
	'syrc',
	'syre',
	'syrj',
	'syrn',
	'thaa',
	'yezi',
]);

/**
 * Resolve writing direction from a BCP 47 language tag (e.g. `ar`, `he-IL`, `ku-Arab`).
 *
 * @param language - Language tag, if known.
 * @returns `'rtl'` for right-to-left scripts/languages, otherwise `'ltr'`.
 */
export const getTextDirection = function getTextDirection(
	language?: string
): TextDirection {
	if (!language) {
		return 'ltr';
	}
	const parts = language.toLowerCase().split('-');
	const extensionStart = parts.findIndex((part) => part.length === 1);
	const [primary = '', ...subtags] =
		extensionStart === -1 ? parts : parts.slice(0, extensionStart);
	const script = subtags.find((subtag) => /^[a-z]{4}$/u.test(subtag));
	if (script) {
		return RTL_SCRIPTS.has(script) ? 'rtl' : 'ltr';
	}
	return RTL_LANGUAGES.has(primary) ? 'rtl' : 'ltr';
};
