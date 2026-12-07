/**
 * Pure DOM helpers for pausing and restoring an iframe's `src`, shared by
 * both the policies iframe blocker and the legacy iframe reconciler without
 * pulling in the legacy consent evaluator.
 */

/**
 * Marks an iframe the blocker paused, as opposed to one whose author uses
 * `data-src` for their own lazy loading. Only a marked iframe is restored
 * when its last gate attribute is removed.
 */
export const PAUSED_ATTRIBUTE = 'data-inth-paused';

/** Move a paused `data-src` back to `src` when it is a web URL. */
export const restoreSource = function restoreSource(
	iframe: HTMLIFrameElement
): void {
	const dataSrc = iframe.getAttribute('data-src');
	if (!dataSrc) {
		return;
	}
	let source: URL;
	try {
		source = new URL(dataSrc, iframe.ownerDocument.baseURI);
	} catch {
		return;
	}
	// Parse before checking the scheme: browsers normalize control characters.
	if (source.protocol !== 'http:' && source.protocol !== 'https:') {
		return;
	}
	iframe.setAttribute('src', source.href);
	iframe.removeAttribute('data-src');
	iframe.removeAttribute(PAUSED_ATTRIBUTE);
};
