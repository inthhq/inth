/**
 * Render-check binding and delivery for stock surfaces (impl/sdk.md §4.6).
 * Every rendered control carries `data-inth-control` and is handed to
 * `session.bind` when the session has a render check; a surface marks its
 * notices delivered once at least half of it is visible for a frame.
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

/**
 * Calls `markDelivered` for each target once `element` is at least 50 %
 * visible. Without `IntersectionObserver` (server, old engines) a mounted
 * element counts as visible.
 */
export const observeDelivery = function observeDelivery(
	session: BindingSession,
	element: Element,
	targets: readonly string[]
): () => void {
	if (targets.length === 0) {
		return () => undefined;
	}
	const deliver = () => {
		for (const target of targets) {
			session.markDelivered(target);
		}
	};
	if (typeof IntersectionObserver === 'undefined') {
		deliver();
		return () => undefined;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries.some((e) => e.intersectionRatio >= 0.5)) {
				observer.disconnect();
				deliver();
			}
		},
		{ threshold: 0.5 }
	);
	observer.observe(element);
	return () => observer.disconnect();
};
