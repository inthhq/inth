/**
 * Render-check binding and delivery for stock surfaces (impl/sdk.md §4.6).
 * Every rendered control carries `data-inth-control` and is handed to
 * `session.bind` when the session has a render check; a surface marks its
 * notices delivered once at least half of it stays visible for a frame.
 */

export const CONTROL_ATTRIBUTE = 'data-inth-control';

/** The session members binding and delivery use. */
export interface BindingSession {
	bind?: (control: string, element: Element) => () => void;
	markDelivered: (target: string) => void;
}

export const bindControl = function bindControl(
	session: BindingSession,
	control: string,
	element: Element
): () => void {
	if (control !== 'surface') {
		element.setAttribute(CONTROL_ATTRIBUTE, control);
	}
	return session.bind?.(control, element) ?? (() => undefined);
};

const nextFrame = (run: () => void): (() => void) => {
	if (typeof requestAnimationFrame === 'function') {
		const id = requestAnimationFrame(run);
		return () => cancelAnimationFrame(id);
	}
	const id = setTimeout(run, 16);
	return () => clearTimeout(id);
};

/**
 * Calls `markDelivered` for each target once `element` has been at least
 * 50 % visible for a frame. Delivery is never synchronous, so a surface can
 * finish rendering before the session reacts. Without
 * `IntersectionObserver` nothing can show the element was seen, so nothing
 * is delivered.
 */
export const observeDelivery = function observeDelivery(
	session: BindingSession,
	element: Element,
	targets: readonly string[]
): () => void {
	if (targets.length === 0 || typeof IntersectionObserver === 'undefined') {
		return () => undefined;
	}
	let cancelFrame: (() => void) | undefined;
	const observer = new IntersectionObserver(
		(entries) => {
			const visible = entries.some((e) => e.intersectionRatio >= 0.5);
			cancelFrame?.();
			cancelFrame = visible
				? nextFrame(() => {
						observer.disconnect();
						for (const target of targets) {
							session.markDelivered(target);
						}
					})
				: undefined;
		},
		{ threshold: 0.5 }
	);
	observer.observe(element);
	return () => {
		cancelFrame?.();
		observer.disconnect();
	};
};
