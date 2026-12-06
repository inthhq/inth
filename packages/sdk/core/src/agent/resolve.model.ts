/**
 * Find what a step names. Agents take names from the person's words, so a
 * step may say "analytics", "Statistik" or "Google Analytics". A name
 * matches by key, by the label the visitor reads, by a common alias, or by
 * whole words, folded for case, accents and `ß`. Two matches are refused,
 * never guessed.
 *
 * @packageDocumentation
 */

/** Something a step can name. */
export interface Named<Kind extends string = string> {
	readonly kind: Kind;
	/** Stable key, such as `measurement` or a vendor id. */
	readonly key: string;
	/** The name shown to the visitor. */
	readonly label: string;
	/** Other names that mean the same thing. */
	readonly aliases?: readonly string[];
}

/** The result of {@link resolveName}. */
export type Resolved<Item> =
	| { readonly found: Item }
	| { readonly ambiguous: readonly Item[] }
	| { readonly missing: true };

/**
 * Words people use for each category, besides its key and label.
 * Lowercase and folded.
 */
export const CATEGORY_ALIASES: Readonly<Record<string, readonly string[]>> = {
	analytics: ['measurement', 'statistics', 'stats', 'performance', 'metrics'],
	experience: ['personalization', 'personalisation', 'preferences'],
	functionality: ['functional', 'function', 'features'],
	marketing: [
		'ads',
		'advertising',
		'advertisement',
		'targeting',
		'targeted advertising',
	],
	necessary: ['essential', 'required', 'strictly necessary', 'technical'],
};

/**
 * Lowercase, without accents, `ß` as `ss`, and every run of characters
 * that is not a letter or digit as one space.
 */
export const fold = function fold(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/ß/gu, 'ss')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
};

/** `phrase` appears in `text` as whole words. Both folded. */
const hasWords = function hasWords(text: string, phrase: string): boolean {
	return phrase !== '' && ` ${text} `.includes(` ${phrase} `);
};

const namesOf = function namesOf(item: Named): string[] {
	return [item.key, item.label, ...(item.aliases ?? [])].map(fold);
};

/**
 * Find the one item `query` names.
 *
 * Exact matches on a key, label or alias win. Otherwise an item matches
 * when one of its names appears in the query as whole words ("turn off
 * analytics cookies"), or the query appears in one of its names ("Google").
 */
export const resolveName = function resolveName<Item extends Named>(
	items: readonly Item[],
	query: string
): Resolved<Item> {
	const wanted = fold(query);
	if (wanted === '') {
		return { missing: true };
	}
	const exact = items.filter((item) => namesOf(item).includes(wanted));
	const matches =
		exact.length > 0
			? exact
			: items.filter((item) =>
					namesOf(item).some(
						(name) => hasWords(wanted, name) || hasWords(name, wanted)
					)
				);
	const [first] = matches;
	if (first === undefined) {
		return { missing: true };
	}
	return matches.length === 1 ? { found: first } : { ambiguous: matches };
};

/** Read a step's on/off argument. Accepts booleans and the usual words. */
export const readSwitch = function readSwitch(
	value: unknown
): boolean | undefined {
	if (typeof value === 'boolean') {
		return value;
	}
	if (value === 1 || value === 0) {
		return value === 1;
	}
	if (typeof value !== 'string') {
		return undefined;
	}
	const word = fold(value);
	if (['true', 'on', 'yes', 'allow', 'allowed', 'accept'].includes(word)) {
		return true;
	}
	if (
		['false', 'off', 'no', 'refuse', 'reject', 'deny', 'denied'].includes(word)
	) {
		return false;
	}
	return undefined;
};
