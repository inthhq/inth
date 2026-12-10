/**
 * The "Consent by" tag for `branding.astro` and the browser-rendered
 * banner, with the markup and classes of React's IAB banner tag. Only the
 * Inth backend hides it, with `branding: 'none'`; no prop, `theme.slots`
 * entry or `noStyle` reaches it.
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import {
	brandingTagHiddenText,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from '@inth/sdk/ui/utils/branding';
import type { BrandingTag } from '@inth/sdk/ui/utils/branding';

import { brandMark } from '../parts/brand-mark';
import { h, toHTML } from '../parts/vnode.model';
import type { VElement } from '../parts/vnode.model';

/** Input for {@link resolveBrandingModel}. */
export interface BrandingModelInput {
	/** The brand the snapshot resolved, or `undefined` when unknown on the server. */
	branding: ConsentSnapshot['branding'] | undefined;
	/** The host to attribute the referral to. */
	hostname?: string;
}

/** The tag for one surface. */
export type BrandingModel = BrandingTag;

/**
 * Resolve the tag for one surface.
 *
 * @param input - The snapshot's brand.
 * @returns The tag, or `null` when branding is unknown on the server or the
 *   Inth backend sent `branding: 'none'`.
 */
export const resolveBrandingModel = function resolveBrandingModel(
	input: BrandingModelInput
): BrandingModel | null {
	if (input.branding === undefined) {
		return null;
	}
	return resolveBrandingTag({
		branding: input.branding,
		hostname: input.hostname,
	});
};

/** The brand's name, which screen readers hear after "Consent by". */
export const brandName = function brandName(tag: BrandingTag): string {
	return tag.brand === 'inth' ? 'Inth' : 'c15t';
};

/** The classes of the IAB banner's "Consent by" attribution. */
export interface ConsentBrandingClasses {
	tag: string;
	tagMark: string;
	visuallyHidden: string;
}

/** @deprecated Use {@link ConsentBrandingClasses}. */
export type ConsentTagClasses = ConsentBrandingClasses;

/**
 * The IAB banner's "Consent by" attribution, with React's markup: the words, the
 * brand mark, and for screen readers the brand's name and that the link opens a
 * new tab.
 *
 * @param tag - The resolved branding badge.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @param classes - The branding classes.
 * @param opensInNewTab - `common.opensInNewTab`, already translated.
 */
export const consentTagTree = function consentTagTree(
	tag: BrandingTag,
	securedBy: string,
	dir: 'ltr' | 'rtl',
	classes: ConsentBrandingClasses,
	opensInNewTab: string = OPENS_IN_NEW_TAB
): VElement {
	return h(
		'a',
		{
			class: classes.tag || undefined,
			dir,
			href: tag.href,
			rel: 'noreferrer',
			target: '_blank',
		},
		h('span', {}, securedBy),
		brandMark(tag.brand, classes.tagMark || undefined),
		h(
			'span',
			{ class: classes.visuallyHidden || undefined },
			brandingTagHiddenText(tag.brand, opensInNewTab)
		)
	);
};

/**
 * The IAB banner's "Consent by" attribution as server HTML, for `branding.astro`.
 *
 * @param tag - The resolved branding badge.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @param classes - The branding classes.
 * @param opensInNewTab - `common.opensInNewTab`, already translated.
 */
export const consentBrandingHTML = function consentBrandingHTML(
	tag: BrandingTag,
	securedBy: string,
	dir: 'ltr' | 'rtl',
	classes: ConsentBrandingClasses,
	opensInNewTab: string = OPENS_IN_NEW_TAB
): string {
	return toHTML([consentTagTree(tag, securedBy, dir, classes, opensInNewTab)]);
};

/** @deprecated Use {@link consentBrandingHTML}. */
export const consentTagHTML = consentBrandingHTML;
