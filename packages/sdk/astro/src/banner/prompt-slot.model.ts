/**
 * DOM slot and marker attributes shared by the server-rendered Astro
 * components and the browser client.
 */

/** Marks where `<IABConsentBanner />` renders when the server had no GVL yet. */
export const IAB_PROMPT_SLOT_ATTRIBUTE = 'data-inth-iab-prompt-slot';

/**
 * Marks where `<ConsentBanner />` renders its policies session prompt,
 * carrying its props and class maps as JSON.
 */
export const SESSION_PROMPT_SLOT_ATTRIBUTE = 'data-inth-session-prompt-slot';

/** Marks a banner, or the required links, rendered from a policies session envelope. */
export const SESSION_BANNER_ATTRIBUTE = 'data-inth-session';

/** Marks the policies session stylesheet, which a page adds once. */
export const SESSION_CSS_ATTRIBUTE = 'data-inth-session-css';
