/**
 * The stylesheet class names the unified folding IAB banner's markup uses.
 *
 * Imported on the server only. The browser-rendered banner receives these
 * through the spot `<IABConsentBanner />` leaves for it rather than importing
 * the class maps itself: in the browser those modules also import their
 * stylesheets, and Astro links every stylesheet a page script can reach,
 * so the page would carry a second copy of rules the integration already
 * injects.
 */

import brandingStyles from '@inth/sdk/ui/styles/components/branding';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import bannerStyles from '@inth/sdk/ui/styles/components/consent-banner';
import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import iabSurfaceStyles from '@inth/sdk/ui/styles/components/iab-surface';

/** Class names for one component, keyed by the stylesheet's own names. */
export type ClassNameMap = Record<string, string | undefined>;

/** The class maps the unified folding IAB banner and its branding tag read. */
export interface IABPromptClassNames {
	surface: ClassNameMap;
	card: ClassNameMap;
	banner: ClassNameMap;
	drawer: ClassNameMap;
	expand: ClassNameMap;
	iabSurface: ClassNameMap;
	button: ClassNameMap;
	branding: ClassNameMap;
}

const pick = function pick(
	source: Record<string, string>,
	keys: string[]
): ClassNameMap {
	return Object.fromEntries(keys.map((key) => [key, source[key]]));
};

/**
 * Join class names, skipping empty ones.
 *
 * @param names - Class names, possibly missing.
 * @returns A space-separated class list.
 */
export const joinClasses = function joinClasses(
	...names: (string | undefined)[]
): string {
	return names.filter(Boolean).join(' ');
};

const CONTAINER_KEYS = [
	'actionGroup',
	'body',
	'card',
	'footer',
	'head',
	'root',
	'shell',
	'tag',
	'tagSlot',
];

/** The unified folding IAB banner's class names, trimmed to the ones its markup uses. */
export const iabPromptClassNames: IABPromptClassNames = {
	banner: pick(bannerStyles, CONTAINER_KEYS),
	branding: pick(brandingStyles, [
		'branding',
		'brandingC15T',
		'brandingC15TMark',
		'brandingContent',
		'brandingCopy',
		'brandingInth',
		'brandingTag',
		'brandingTagBanner',
		'brandingTagDialog',
		'brandingText',
		'brandingWordmark',
		'brandingWordmarkLabel',
	]),
	button: pick(buttonStyles, ['button']),
	card: pick(cardStyles, CONTAINER_KEYS),
	drawer: pick(drawerStyles, CONTAINER_KEYS),
	expand: pick(expandStyles, ['group', 'inner', 'panel', 'scroll']),
	iabSurface: pick(iabSurfaceStyles, [
		'inlineLink',
		'legalNote',
		'moreChip',
		'previewInner',
		'previewWrap',
		'purposeChip',
		'purposeChips',
		'root',
		'shell',
		'titleRow',
	]),
	surface: pick(surfaceStyles, [
		'actionGroup',
		'card',
		'close',
		'description',
		'footer',
		'head',
		'root',
		'scrim',
		'shell',
		'tag',
		'tagMark',
		'title',
		'visuallyHidden',
	]),
};
