/**
 * Overlay class/style metadata for browser-rendered non-blocking IAB prompts,
 * stored off-DOM so `buildIABPrompt` keeps exact markup parity with SSR while
 * allowing reopened blocking preferences to materialize the matching scrim.
 *
 * @internal
 */

export interface IABOverlayMeta {
	class?: string;
	style?: string;
}

const overlayMeta = new WeakMap<HTMLElement, IABOverlayMeta>();

export const setIABOverlayMeta = function setIABOverlayMeta(
	banner: HTMLElement,
	meta: IABOverlayMeta
): void {
	overlayMeta.set(banner, meta);
};

export const getIABOverlayMeta = function getIABOverlayMeta(
	banner: HTMLElement
): IABOverlayMeta | undefined {
	return overlayMeta.get(banner);
};
