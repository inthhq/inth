/**
 * The brand mark in the "Consent by" tag, as React's `BrandMarkIcon`
 * renders it.
 */

import { BRAND_MARKS } from '@inth/sdk/ui/utils/branding';

import { raw } from './vnode.model';
import type { VElement } from './vnode.model';

/**
 * The brand mark as an inline SVG.
 *
 * @param mark - The brand.
 * @param className - The mark's class.
 */
export const brandMark = function brandMark(
	mark: 'inth' | 'c15t',
	className: string | undefined
): VElement {
	const glyph = BRAND_MARKS[mark];
	const paths = glyph.paths
		.map((path) =>
			path.evenOdd
				? `<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="${path.d}"></path>`
				: `<path fill="currentColor" d="${path.d}"></path>`
		)
		.join('');
	return raw(
		'svg',
		{
			'aria-hidden': 'true',
			class: className,
			fill: 'none',
			viewBox: glyph.viewBox,
			xmlns: 'http://www.w3.org/2000/svg',
		},
		paths
	);
};
