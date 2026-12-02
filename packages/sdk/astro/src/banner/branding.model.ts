/**
 * The "Consent by" tag for `branding.astro` and the browser-rendered
 * banner. Only the Inth backend hides it, with `branding: 'none'`; no
 * prop, `theme.slots` entry or `noStyle` reaches it.
 */

import type { ConsentSnapshot } from '@inth/sdk/engine';
import { resolveBrandingTag } from '@inth/sdk/ui/utils/branding';
import type { BrandingSurface, BrandingTag } from '@inth/sdk/ui/utils/branding';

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
