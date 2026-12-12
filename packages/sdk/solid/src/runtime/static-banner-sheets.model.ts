/**
 * The attribute `consentManifest()` from `@inth/solid/vite` puts on each
 * stylesheet it writes into `index.html` for the static banner. The build
 * plugin and the browser both read it, so this module imports nothing.
 *
 * Other Inth packages write `<style data-inth-styles>` elements of their
 * own, such as `@inth/astro` around a Solid island. This attribute tells
 * the static banner's sheets apart from those, so the app's banner removes
 * only the ones the plugin wrote.
 *
 * @internal
 */
export const STATIC_BANNER_SHEET_ATTR = 'data-inth-static-sheet';
