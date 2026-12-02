/**
 * The "Consent by" tag for the browser-rendered banners.
 */

import { defaultTranslationConfig } from '@inth/sdk/engine';
import type { ConsentSnapshot } from '@inth/sdk/engine';
import brandingStyles from '@inth/sdk/ui/styles/components/branding';
import { brandMarkSvg, resolveBrandMark } from '@inth/sdk/ui/utils/branding';

import { brandName, resolveBrandingModel } from '../banner/branding.model';
import type { BrandingModelInput } from '../banner/branding.model';
import { createElement } from './create-element';

/**
 * Build the "Consent by" tag `branding.astro` renders.
 *
 * @param input - The snapshot's brand and the banner's classes.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @returns The tag, or `null` when branding is unknown or the Inth backend sent `branding: 'none'`.
 */
export const renderBrandingTag = function renderBrandingTag(
	input: Omit<BrandingModelInput, 'hostname'>,
	securedBy: string,
	dir: 'ltr' | 'rtl' = 'ltr'
): HTMLElement | null {
	const tag = resolveBrandingModel({
		...input,
		hostname: window.location.hostname,
	});
	if (!tag) {
		return null;
	}
	const { classes } = tag;
	let wordmark: HTMLElement;
	if (tag.brand === 'inth') {
		wordmark = createElement('span', { class: classes.wordmark, dir: 'ltr' });
		wordmark.innerHTML = brandMarkSvg('inth');
	} else {
		const mark = createElement('span', { class: classes.mark });
		mark.innerHTML = brandMarkSvg('c15t');
		wordmark = createElement('span', { class: classes.wordmark, dir: 'ltr' }, [
			mark,
			createElement('span', { class: classes.label }, ['c15t']),
		]);
	}
	return createElement(
		'a',
		{
			'aria-label': `${securedBy} ${brandName(tag)}`,
			class: classes.root,
			dir,
			href: tag.href,
		},
		[
			createElement('span', { class: classes.content }, [
				createElement('span', { class: classes.copy }, [
					createElement('span', { class: classes.text }, [securedBy]),
				]),
				wordmark,
			]),
		]
	);
};

const BRANDING_HREF_PREFIXES = ['https://inth.com', 'https://c15t.com'];

const findBrandingBeforeCard = function findBrandingBeforeCard(
	card: Element
): HTMLAnchorElement | null {
	let node = card.previousElementSibling;
	while (node) {
		if (node.localName === 'a') {
			const href = node.getAttribute('href') ?? '';
			if (BRANDING_HREF_PREFIXES.some((prefix) => href.startsWith(prefix))) {
				return node as HTMLAnchorElement;
			}
		}
		node = node.previousElementSibling;
	}
	return null;
};

const resolveSecuredBy = function resolveSecuredBy(
	snapshot: ConsentSnapshot
): string {
	const custom = (
		snapshot.translations?.translations as
			| { common?: { securedBy?: string } }
			| undefined
	)?.common?.securedBy;
	if (custom) {
		return custom;
	}
	return (
		(
			defaultTranslationConfig.translations.en as {
				common?: { securedBy?: string };
			}
		).common?.securedBy ?? 'Consent by'
	);
};

/**
 * Keep a server-rendered IAB banner's "Consent by" tag in step with the
 * snapshot's `branding`. Where the server could not know `branding`, server
 * HTML leaves the tag out; this inserts it once the browser snapshot knows
 * `branding !== 'none'`, and removes any tag if the backend sent `'none'`.
 */
export const syncIABBannerBranding = function syncIABBannerBranding(
	banner: HTMLElement,
	snapshot: ConsentSnapshot
): void {
	if (snapshot.policyPending || snapshot.branding === undefined) {
		return;
	}
	const card = banner.querySelector<HTMLElement>(
		'[data-testid="iab-consent-banner-card"]'
	);
	if (!card?.parentElement) {
		return;
	}
	const existing = findBrandingBeforeCard(card);
	if (snapshot.branding === 'none') {
		existing?.remove();
		return;
	}
	const brand = resolveBrandMark(snapshot.branding);
	const expectedHost =
		brand === 'inth' ? 'https://inth.com' : 'https://c15t.com';
	if (existing?.getAttribute('href')?.startsWith(expectedHost)) {
		return;
	}
	existing?.remove();
	const dir = banner.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr';
	const node = renderBrandingTag(
		{
			branding: snapshot.branding,
			styles: brandingStyles,
			surface: 'iab-banner',
		},
		resolveSecuredBy(snapshot),
		dir
	);
	if (node) {
		card.before(node);
	}
};
