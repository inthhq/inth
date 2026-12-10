/**
 * The "Consent by" tag and the brand marks, resolved once for every
 * adapter. Each adapter renders this model as its own markup.
 */

import type { KernelBranding } from '@inth/sdk-core';

/** Which mark a brand shows. `consent` is an older name for `inth`. */
export type BrandMark = 'inth' | 'c15t';

/** One path of a brand mark. `evenOdd` paths cut shapes out of the fill. */
export interface BrandMarkPath {
	readonly d: string;
	readonly evenOdd?: boolean;
}

/** A brand mark's `viewBox` and paths, filled with `currentColor`. */
export interface BrandMarkGlyph {
	readonly viewBox: string;
	readonly paths: readonly BrandMarkPath[];
}

/** The INTH monogram and the c15t node graph. */
export const BRAND_MARKS: Readonly<Record<BrandMark, BrandMarkGlyph>> = {
	c15t: {
		paths: [
			{
				d: 'M223.178.313c39.064 0 70.732 31.668 70.732 70.732-.001 39.064-31.668 70.731-70.732 70.731-12.181 0-23.642-3.079-33.649-8.502l-55.689 55.689a70.267 70.267 0 0 1 5.574 13.441h167.531c8.695-29.217 35.762-50.523 67.804-50.523 39.064 0 70.731 31.668 70.731 70.732s-31.668 70.732-70.731 70.732c-32.042 0-59.108-21.306-67.803-50.523H139.413a70.417 70.417 0 0 1-7.888 17.396l54.046 54.046c10.893-6.851 23.786-10.815 37.605-10.815 39.064 0 70.732 31.669 70.732 70.733 0 39.064-31.668 70.731-70.732 70.731s-70.732-31.667-70.732-70.731c0-10.518 2.296-20.499 6.414-29.471l-57.78-57.78c-8.972 4.117-18.952 6.414-29.47 6.414-39.063 0-70.731-31.668-70.732-70.732 0-39.064 31.669-70.732 70.733-70.732 12.18 0 23.642 3.079 33.649 8.502l55.688-55.688c-5.423-10.007-8.502-21.469-8.502-33.65 0-39.064 31.668-70.733 70.732-70.733Zm0 343.555c-16.742 0-30.314 13.572-30.314 30.314 0 16.741 13.572 30.313 30.314 30.313s30.314-13.572 30.314-30.313c0-16.742-13.572-30.314-30.314-30.314ZM71.611 192.299c-16.742 0-30.315 13.572-30.315 30.314s13.573 30.314 30.315 30.314c16.741 0 30.313-13.572 30.313-30.314 0-16.741-13.572-30.314-30.313-30.314Zm303.138 0c-16.729 0-30.294 13.551-30.315 30.275l.001.039-.001.038c.021 16.725 13.586 30.276 30.315 30.276 16.741 0 30.313-13.572 30.313-30.314 0-16.741-13.572-30.314-30.313-30.314ZM223.178 40.73c-16.742 0-30.314 13.573-30.314 30.315s13.573 30.313 30.314 30.313c16.742 0 30.313-13.572 30.314-30.313 0-16.742-13.572-30.314-30.314-30.315Z',
			},
		],
		viewBox: '0 0 446 445',
	},
	inth: {
		paths: [
			{
				d: 'M40.9164 0V8.26444H27.6933V26.7966H40.9164V35.0608H6.15594V26.7966H19.3788V8.26444H6.15594V0H40.9164Z',
			},
			{
				d: 'M72.1149 20.1264V0H80.0343V35.0608H74.2747L54.9798 14.8193V35.0608H47.0604V0H52.964L72.1149 20.1264Z',
			},
			{
				d: 'M71.36 41.6H88V89.6H0V41.6H61.12V31.04L71.36 41.6ZM6.15594 48.0891V56.4034H19.1784V83.2H27.4428V56.4034H40.5656V48.0891H6.15594ZM47.0603 48.1391V83.2H55.3247V70.2441H71.7531V83.2H80.0675V48.1391H71.7531V61.9797H55.3247V48.1391H47.0603Z',
				evenOdd: true,
			},
		],
		viewBox: '0 0 88 90',
	},
};

/**
 * The mark a brand shows, on the tag and on the dialog trigger. Only
 * `c15t` shows the c15t mark; every other value, and a snapshot with no
 * branding, shows the INTH mark.
 */
export const resolveBrandMark = function resolveBrandMark(
	branding: KernelBranding | null | undefined
): BrandMark {
	return branding === 'c15t' ? 'c15t' : 'inth';
};

/**
 * A brand mark as static SVG markup, for adapters that write HTML. It is
 * decorative, so it has no `<title>` and no `id` that two tags on one page
 * could repeat.
 *
 * @returns An `aria-hidden` `<svg>` string.
 */
export const brandMarkSvg = function brandMarkSvg(mark: BrandMark): string {
	const glyph = BRAND_MARKS[mark];
	const paths = glyph.paths
		.map((path) =>
			path.evenOdd
				? `<path clip-rule="evenodd" d="${path.d}" fill="currentColor" fill-rule="evenodd"></path>`
				: `<path d="${path.d}" fill="currentColor"></path>`
		)
		.join('');
	return `<svg aria-hidden="true" fill="none" viewBox="${glyph.viewBox}" xmlns="http://www.w3.org/2000/svg">${paths}</svg>`;
};

/**
 * The stock surface a tag sits on. Every surface shows the same floating
 * tag; the surface only says where its markup goes.
 */
export type BrandingSurface =
	| 'banner'
	| 'dialog'
	| 'widget'
	| 'iab-banner'
	| 'iab-dialog';

/** Where attribution sits: on top of the banner, or inside the dialog. */
export type BrandingVariant = 'banner' | 'dialog';

/** @deprecated Use {@link BrandingVariant}. */
export type BrandingTagVariant = 'banner-tag' | 'dialog-tag';
/** Input for {@link resolveBrandingTag}. */
export interface BrandingTagInput {
	/**
	 * The `branding` the Inth backend sent. Only the backend hides the tag,
	 * with `'none'`; nothing a site passes to the SDK does.
	 */
	branding: KernelBranding | null | undefined;
	/**
	 * The page's hostname, sent as `?ref=`. Leave it out while server HTML
	 * hydrates, so the client's `href` matches the server's.
	 */
	hostname?: string;
}

/**
 * Everything the tag's markup needs. Each adapter draws it as the
 * `consent-surface` `.tag`: the words, the mark (`.tagMark`) and the
 * brand's name for screen readers (`.visuallyHidden`).
 */
export interface BrandingTag {
	/** The mark to show. */
	brand: BrandMark;
	href: string;
}

/** The English `common.opensInNewTab`, for tags that always read English. */
export const OPENS_IN_NEW_TAB = 'opens in a new tab';

/**
 * What screen readers hear after "Consent by": the brand's name, then that
 * the link opens a new tab. The tag shows it in its `.visuallyHidden` span.
 *
 * @param brand - The tag's mark.
 * @param opensInNewTab - `common.opensInNewTab`, already translated.
 * @returns For example, "Inth (opens in a new tab)".
 */
export const brandingTagHiddenText = function brandingTagHiddenText(
	brand: BrandMark,
	opensInNewTab: string
): string {
	return `${brand === 'inth' ? 'Inth' : 'c15t'} (${opensInNewTab})`;
};

/**
 * Resolve the "Consent by" tag.
 *
 * @returns The tag, or `null` when the Inth backend sent `branding: 'none'`.
 */
export const resolveBrandingTag = function resolveBrandingTag(
	input: BrandingTagInput
): BrandingTag | null {
	if (input.branding === 'none') {
		return null;
	}
	const brand = resolveBrandMark(input.branding);
	const ref = input.hostname ? `?ref=${input.hostname}` : '';
	return {
		brand,
		href: `https://${brand === 'inth' ? 'inth.com' : 'c15t.com'}${ref}`,
	};
};
