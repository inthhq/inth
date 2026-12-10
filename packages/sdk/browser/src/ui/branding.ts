import type { ConsentSnapshot } from '@inth/sdk-core';
import {
	BRAND_MARKS,
	brandingTagHiddenText,
	resolveBrandingTag,
	resolveBrandMark,
} from '@inth/sdk-ui/utils/branding';
import type { BrandMark } from '@inth/sdk-ui/utils/branding';

import { classes as surfaceStyles } from '../generated/ui/surface';
import { cx, h, svg } from './h';

/** What {@link renderBranding} needs. */
export interface BrandingParams {
	/** The brand the transport resolved. */
	branding: ConsentSnapshot['branding'];
	/** "Consent by", already translated. */
	securedBy: string;
	/** `common.opensInNewTab`, already translated. */
	opensInNewTab: string;
	/** The container's own `.tag` class, which places the tag. */
	className?: string;
}

const drawMark = function drawMark(
	mark: BrandMark,
	className?: string
): SVGSVGElement {
	const glyph = BRAND_MARKS[mark];
	const element = svg(glyph.viewBox, [], { class: className, fill: 'none' });
	for (const path of glyph.paths) {
		const node = document.createElementNS(element.namespaceURI, 'path');
		node.setAttribute('fill', 'currentColor');
		node.setAttribute('d', path.d);
		if (path.evenOdd) {
			node.setAttribute('fill-rule', 'evenodd');
			node.setAttribute('clip-rule', 'evenodd');
		}
		element.append(node);
	}
	return element;
};

/**
 * The brand's compact mark, as on the other SDKs' triggers.
 *
 * @returns A decorative, `currentColor` SVG.
 */
export const createBrandMark = function createBrandMark(
	value: ConsentSnapshot['branding']
): SVGSVGElement {
	return drawMark(resolveBrandMark(value));
};

/**
 * Render the floating "Consent by [INTH]" tag, with the markup and classes
 * of the other SDKs' prompt tag, or nothing when the Inth backend sent
 * `branding: 'none'`.
 *
 * @returns The anchor, or `null` when hidden by the backend.
 */
export const renderBranding = function renderBranding(
	params: BrandingParams
): HTMLElement | null {
	const tag = resolveBrandingTag({
		branding: params.branding,
		hostname:
			typeof window === 'undefined' ? undefined : window.location.hostname,
	});
	if (!tag) {
		return null;
	}
	return h(
		'a',
		{
			class: cx(surfaceStyles.tag, params.className),
			href: tag.href,
			rel: 'noreferrer',
			target: '_blank',
		},
		h('span', {}, params.securedBy),
		drawMark(tag.brand, surfaceStyles.tagMark),
		h(
			'span',
			{ class: surfaceStyles.visuallyHidden },
			brandingTagHiddenText(tag.brand, params.opensInNewTab)
		)
	);
};
