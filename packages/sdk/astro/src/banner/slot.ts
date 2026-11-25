/**
 * Marks where `<ConsentBanner />` would have rendered, carrying its props as
 * JSON, so the browser can render the banner in the same spot.
 *
 * Its own module so the boot script can look for the spot without pulling
 * in the banner's class maps and stylesheet.
 */
export const PROMPT_SLOT_ATTRIBUTE = 'data-inth-prompt-slot';

/** The same, for `<IABConsentBanner />`. */
export const IAB_PROMPT_SLOT_ATTRIBUTE = 'data-inth-iab-prompt-slot';

/**
 * The same, for a `<ConsentBanner envelope>` on contract 2. The browser
 * renders the banner from the page's session after this spot, replacing
 * any banner the server rendered from the first-paint envelope.
 */
export const SESSION_PROMPT_SLOT_ATTRIBUTE = 'data-inth-session-prompt-slot';

/** Marks a banner, or the required links, rendered from a contract-2 envelope. */
export const SESSION_BANNER_ATTRIBUTE = 'data-inth-session';

/** Marks the contract-2 stylesheet, which a page adds once. */
export const SESSION_CSS_ATTRIBUTE = 'data-inth-session-css';

/**
 * The consent models an `<IABConsentBanner />` spot answers, so the boot
 * script can pick the IAB banner over the standard one without loading
 * either renderer first.
 *
 * @param spot - The spot the IAB banner left.
 * @returns The models from its `models` prop, or `['iab']`.
 */
export const readIABSpotModels = function readIABSpotModels(
	spot: Element
): string[] {
	try {
		const data = JSON.parse(spot.getAttribute(IAB_PROMPT_SLOT_ATTRIBUTE) ?? '');
		const models: unknown = data?.props?.models;
		return Array.isArray(models) ? models.map(String) : ['iab'];
	} catch {
		return ['iab'];
	}
};
