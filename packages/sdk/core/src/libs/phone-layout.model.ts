/**
 * Phone viewport breakpoint shared by prompt layout resolution and
 * viewport media-query hooks. Kept separate from `consent-layout.model` so
 * hooks reading `PHONE_LAYOUT_QUERY` do not pull in the full layout resolver.
 */

/**
 * Widest viewport, in CSS pixels, that renders the phone layout. A side
 * Drawer needs about 460px plus room for the page, so narrower windows
 * get the bottom Drawer instead.
 */
export const PHONE_LAYOUT_MAX_WIDTH = 640;

/** Media query matching {@link PHONE_LAYOUT_MAX_WIDTH}. */
export const PHONE_LAYOUT_QUERY = `(max-width: ${PHONE_LAYOUT_MAX_WIDTH}px)`;
