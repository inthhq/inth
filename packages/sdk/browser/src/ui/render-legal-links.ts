import type { LegalLinks } from '@inth/sdk-core';
import type { LegalLinksTranslations } from '@inth/sdk-translations';
import {
	legalLinkNewTabCue,
	resolveLegalLinkEntries,
} from '@inth/sdk-ui/utils/legal-links';

import { classes } from '../generated/styles';
import { classes as surfaceStyles } from '../generated/ui/surface';
import { h } from './h';

/** What {@link renderLegalLinks} needs. */
export interface LegalLinksParams {
	/** Which links to render; `null` or empty renders none. */
	keys: (keyof LegalLinks)[] | null | undefined;
	/** The configured links. */
	legalLinks: LegalLinks | undefined;
	/** Translated labels, used when a link carries none of its own. */
	labels: Partial<LegalLinksTranslations>;
	/** Prefix for each link's test id. */
	testIdPrefix: string;
	/** Ship the DOM without class names. */
	noStyle: boolean;
	/**
	 * `common.opensInNewTab`, already translated, which a link that opens in a
	 * new tab reads to screen readers after its label. English when left out.
	 */
	opensInNewTab?: string;
}

/**
 * Render the inline legal links a surface shows after its description.
 *
 * Matches the React banner's `InlineLegalLinks`: a space first, then each
 * link, with a comma inside every link but the last and a space after it. A
 * link that opens in a new tab hides its comma from screen readers and ends
 * with a visually hidden span that says it opens a new tab.
 *
 * @returns A wrapper holding the links, or nothing when there are none.
 */
export const renderLegalLinks = function renderLegalLinks(
	params: LegalLinksParams
): HTMLElement[] {
	const entries = resolveLegalLinkEntries(
		params.legalLinks,
		params.keys,
		params.labels
	);
	if (entries.length === 0) {
		return [];
	}
	return [
		h(
			'span',
			{},
			' ',
			...entries.map((link) =>
				h(
					'span',
					{},
					h(
						'a',
						{
							class: params.noStyle ? '' : classes.legalLinks.legalLink,
							'data-testid': `${params.testIdPrefix}-${link.key}`,
							href: link.href,
							rel: link.rel,
							target: link.target,
						},
						link.label,
						...(link.opensInNewTab
							? [
									link.separated
										? h('span', { 'aria-hidden': 'true' }, ',')
										: null,
									h(
										'span',
										{ class: surfaceStyles.visuallyHidden },
										legalLinkNewTabCue(link, params.opensInNewTab)
									),
								]
							: [link.separated ? ',' : null])
					),
					link.separated ? ' ' : null
				)
			)
		),
	];
};
