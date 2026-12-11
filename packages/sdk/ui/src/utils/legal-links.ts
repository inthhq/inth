import type { LegalLinks } from '@inth/sdk-core';
import type { LegalLinksTranslations } from '@inth/sdk-translations';

import { OPENS_IN_NEW_TAB } from './branding';

/** Which legal links a surface shows. `null` or unset shows none. */
export type LegalLinkKeys = readonly (keyof LegalLinks)[] | null | undefined;

/** One legal link, ready to render. */
export interface LegalLinkEntry {
	readonly key: keyof LegalLinks;
	readonly href: string;
	readonly label: string;
	readonly target: '_blank' | '_self';
	/**
	 * Whether the link opens in a new tab (`target: '_blank'`). Such a link
	 * says so to screen readers: see {@link legalLinkNewTabCue}.
	 */
	readonly opensInNewTab: boolean;
	/** The link's own `rel`, else `noopener noreferrer` for a new tab. */
	readonly rel: string | undefined;
	/** Whether a comma and a space follow it: every link but the last. */
	readonly separated: boolean;
}

/** English labels, as in `@inth/sdk-translations/en`; a test keeps them equal. */
export const ENGLISH_LEGAL_LINK_LABELS: LegalLinksTranslations = {
	cookiePolicy: 'Cookie Policy',
	privacyPolicy: 'Privacy Policy',
	termsOfService: 'Terms of Service',
};

/**
 * The legal links a surface shows after its description, in the order the
 * surface asks for. A link without an `href` is skipped. A link opens in a
 * new tab unless it sets `target: '_self'`. A label falls back to the
 * translation for its type, then to English.
 *
 * Every stock surface renders them the same way: a space first, then each
 * link, with a comma inside every link but the last and a space after it.
 * A link that opens in a new tab hides that comma from screen readers and
 * ends with {@link legalLinkNewTabCue} in a visually hidden span, so it
 * reads "Privacy Policy (opens in a new tab)". The cue comes after the
 * comma: a span between the label and the comma would break their kerning
 * and nudge the next link.
 *
 * @param links - The configured legal links.
 * @param keys - Which links the surface shows.
 * @param labels - The active language's `legalLinks` translations.
 * @returns The links to render; empty when there are none.
 */
export const resolveLegalLinkEntries = function resolveLegalLinkEntries(
	links: LegalLinks | undefined,
	keys: LegalLinkKeys,
	labels?: Partial<LegalLinksTranslations>
): LegalLinkEntry[] {
	if (!(links && keys)) {
		return [];
	}
	const present = keys.filter((key) => links[key]?.href);
	return present.map((key, index) => {
		const link = links[key] as NonNullable<LegalLinks[typeof key]>;
		const target = link.target || '_blank';
		return {
			href: link.href,
			key,
			label: link.label ?? labels?.[key] ?? ENGLISH_LEGAL_LINK_LABELS[key],
			opensInNewTab: target === '_blank',
			rel:
				link.rel || (target === '_blank' ? 'noopener noreferrer' : undefined),
			separated: index < present.length - 1,
			target,
		};
	});
};

/**
 * What screen readers hear after a legal link's label when the link opens in
 * a new tab, such as " (opens in a new tab)". Each surface renders it in a
 * visually hidden span at the end of the link, so the link looks the same
 * and reads "Privacy Policy (opens in a new tab)". There is no visible icon.
 *
 * @param entry - The resolved link.
 * @param opensInNewTab - `common.opensInNewTab`, already translated.
 * @returns The cue, or an empty string for a link that opens in the same tab.
 */
export const legalLinkNewTabCue = function legalLinkNewTabCue(
	entry: Pick<LegalLinkEntry, 'opensInNewTab'>,
	opensInNewTab: string = OPENS_IN_NEW_TAB
): string {
	return entry.opensInNewTab ? ` (${opensInNewTab})` : '';
};
