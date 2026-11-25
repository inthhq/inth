/**
 * The DOM side of the stock surfaces (impl/sdk.md §4.6): render-check
 * binding and the visibility a notice's delivery waits for. The controller
 * reaches the DOM only through a {@link SurfaceAdapter}, so its state stays
 * a pure projection of the session and a framework can bring its own.
 */

export const CONTROL_ATTRIBUTE = 'data-inth-control';

/** The session member binding uses. */
export interface BindingSession {
	bind?: (control: string, element: Element) => () => void;
}

/**
 * Everything the controller needs from its host. Each method returns a
 * cancel; `dispose()` on the controller calls every one still running.
 */
export interface SurfaceAdapter {
	/**
	 * Calls `visible` once `element` has been at least half inside its
	 * clipped viewport for a frame, and at that frame is still connected,
	 * rendered and half visible. Never synchronous.
	 */
	observeVisible: (element: Element, visible: () => void) => () => void;
	/** Runs `run` after `ms`. */
	schedule: (run: () => void, ms: number) => () => void;
	/** Calls `listener` with the viewport width whenever it changes. */
	watchViewport: (listener: (width: number) => void) => () => void;
	/** The viewport width now, read only after first paint. */
	viewportWidth: () => number | undefined;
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

/** Whether nothing hides `element` (§4.6 visible: display, visibility, opacity, inert, aria-hidden). */
const rendered = function rendered(element: Element): boolean {
	if (element.closest('[inert],[aria-hidden="true"]')) {
		return false;
	}
	if (typeof element.checkVisibility === 'function') {
		return element.checkVisibility({
			opacityProperty: true,
			visibilityProperty: true,
		});
	}
	for (let at: Element | null = element; at; at = at.parentElement) {
		const style = getComputedStyle(at);
		if (
			style.display === 'none' ||
			style.visibility === 'hidden' ||
			style.opacity === '0'
		) {
			return false;
		}
	}
	return true;
};

const HALF = 0.5;

/**
 * The browser adapter. Without `IntersectionObserver` nothing can show an
 * element was seen, so nothing is delivered.
 */
export const createDomAdapter = function createDomAdapter(): SurfaceAdapter {
	return {
		observeVisible(element, visible) {
			if (typeof IntersectionObserver === 'undefined') {
				return () => undefined;
			}
			let ratio = 0;
			let cancelFrame: (() => void) | undefined;
			const observer = new IntersectionObserver(
				(entries) => {
					ratio = entries.at(-1)?.intersectionRatio ?? ratio;
					cancelFrame?.();
					cancelFrame =
						ratio >= HALF
							? nextFrame(() => {
									cancelFrame = undefined;
									if (
										element.isConnected &&
										ratio >= HALF &&
										rendered(element)
									) {
										observer.disconnect();
										visible();
									}
								})
							: undefined;
				},
				{ threshold: HALF }
			);
			observer.observe(element);
			return () => {
				cancelFrame?.();
				observer.disconnect();
			};
		},
		schedule(run, ms) {
			const id = setTimeout(run, ms);
			return () => clearTimeout(id);
		},
		viewportWidth: () =>
			typeof window === 'undefined' ? undefined : window.innerWidth,
		watchViewport(listener) {
			if (typeof window === 'undefined') {
				return () => undefined;
			}
			const resize = () => listener(window.innerWidth);
			window.addEventListener('resize', resize);
			return () => window.removeEventListener('resize', resize);
		},
	};
};
