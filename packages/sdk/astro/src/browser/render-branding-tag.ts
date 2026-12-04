/**
 * The "Consent by" tag for the browser-rendered banners.
 */

import { defaultTranslationConfig } from '@inth/sdk/engine';
import type { ConsentSnapshot } from '@inth/sdk/engine';
import { resolveBrandMark } from '@inth/sdk/ui/utils/branding';

import {
	iabPromptClassNames,
	joinClasses,
} from '../banner/banner-class-names.model';
import { consentTagTree, resolveBrandingModel } from '../banner/branding.model';
import type {
	BrandingModelInput,
	ConsentTagClasses,
} from '../banner/branding.model';
import { patchElement } from '../parts/patch-element';

/**
 * Build the "Consent by" tag `branding.astro` renders.
 *
 * @param input - The snapshot's brand and the surface.
 * @param securedBy - "Consent by", already translated.
 * @param dir - The text direction of `securedBy`.
 * @param classes - The tag's classes.
 * @returns The tag, or `null` when branding is unknown or the Inth backend sent `branding: 'none'`.
 */
export const renderBrandingTag = function renderBrandingTag(
	input: Omit<BrandingModelInput, 'hostname' | 'styles'>,
	securedBy: string,
	dir: 'ltr' | 'rtl',
	classes: ConsentTagClasses
): HTMLElement | null {
	const tag = resolveBrandingModel({
		...input,
		hostname: window.location.hostname,
		styles: {},
	});
	if (!tag) {
		return null;
	}
	const element = document.createElement('a');
	patchElement(element, consentTagTree(tag, securedBy, dir, classes));
	return element;
};

/** The tag's classes on a banner, from the container it is placed in. */
const tagClassesFor = function tagClassesFor(
	banner: HTMLElement
): ConsentTagClasses {
	const { banner: bar, card, drawer, surface } = iabPromptClassNames;
	const containers: Record<string, typeof card> = { banner: bar, card, drawer };
	const container = (banner.dataset.placement ?? '').split('-')[0] ?? '';
	return {
		tag: joinClasses(surface.tag, containers[container]?.tag),
		tagMark: joinClasses(surface.tagMark),
		visuallyHidden: joinClasses(surface.visuallyHidden),
	};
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
		{ branding: snapshot.branding, surface: 'iab-banner' },
		resolveSecuredBy(snapshot),
		dir,
		tagClassesFor(banner)
	);
	if (node) {
		card.before(node);
	}
};
