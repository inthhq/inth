/**
 * The "Consent by" tag for `branding.astro` and the browser-rendered
 * banner, with the markup and classes of React's IAB banner tag. Only the
 * Inth backend hides it, with `branding: 'none'`; no prop, `theme.slots`
 * entry or `noStyle` reaches it.
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import { resolveBrandingTag } from '@inth/sdk/ui/utils/branding';
import type { BrandingSurface, BrandingTag } from '@inth/sdk/ui/utils/branding';

import { brandMark } from '../parts/brand-mark';
import { h, toHTML } from '../parts/vnode.model';
import type { VElement } from '../parts/vnode.model';
import type { ClassNameMap } from './banner-class-names.model';

/** Input for {@link resolveBrandingModel}. */
export interface BrandingModelInput {
	/** The surface the tag sits on. */
	surface: BrandingSurface;
	/** The brand the snapshot resolved, or `undefined` when unknown on the server. */
	branding: ConsentSnapshot['branding'] | undefined;
	/** The host to attribute the referral to. */
	hostname?: string;
	/** The branding stylesheet's class names. */
	styles: ClassNameMap;
}

/** The tag for one surface. */
export type BrandingModel = BrandingTag;

/**
 * Resolve the tag for one surface.
 *
 * @param input - The snapshot's brand and the surface.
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
		styles: input.styles,
		surface: input.surface,
	});
};

/** The brand's name, which screen readers hear after "Consent by". */
export const brandName = function brandName(tag: BrandingTag): string {
	return tag.brand === 'inth' ? 'Inth' : 'c15t';
};

/** The classes of the IAB banner's "Consent by" tag. */
export interface ConsentTagClasses {
	tag: string;
	tagMark: string;
	visuallyHidden: string;
}

/**
 * The IAB banner's "Consent by" tag, with React's markup: the words, the
 * brand mark, and the brand's name for screen readers.
 *
 * @param tag - The resolved tag.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @param classes - The tag's classes.
 */
export const consentTagTree = function consentTagTree(
	tag: BrandingTag,
	securedBy: string,
	dir: 'ltr' | 'rtl',
	classes: ConsentTagClasses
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
		h('span', { class: classes.visuallyHidden || undefined }, brandName(tag))
	);
};

/**
 * The IAB banner's "Consent by" tag as server HTML, for `branding.astro`.
 *
 * @param tag - The resolved tag.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @param classes - The tag's classes.
 */
export const consentTagHTML = function consentTagHTML(
	tag: BrandingTag,
	securedBy: string,
	dir: 'ltr' | 'rtl',
	classes: ConsentTagClasses
): string {
	return toHTML([consentTagTree(tag, securedBy, dir, classes)]);
};
