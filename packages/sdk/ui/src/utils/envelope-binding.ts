/**
 * The DOM side of the stock surfaces (impl/sdk.md §4.6): render-check
 * binding and the visibility a notice's delivery waits for. The controller
 * reaches the DOM only through a {@link SurfaceAdapter}, so its state stays
 * a pure projection of the session and a framework can bring its own.
 */

import { SHEET_BELOW_PX } from './envelope-surface';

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
	 * rendered, half visible and not covered by another element. It checks
	 * again every frame while half visible, so an element uncovered later
	 * is still seen. Never synchronous.
	 */
	observeVisible: (element: Element, visible: () => void) => () => void;
	/** Runs `run` after `ms`. */
	schedule: (run: () => void, ms: number) => () => void;
	/** Calls `listener` with the viewport width whenever it changes. */
	watchViewport: (listener: (width: number) => void) => () => void;
	/** The viewport width now, read only after first paint. */
	viewportWidth: () => number | undefined;
	/**
	 * Whether the viewport is under the sheet breakpoint now, by the same
	 * media query the stylesheet uses; `undefined` without `matchMedia`.
	 */
	narrow?: () => boolean | undefined;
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
 * Whether the topmost element at `element`'s centre is `element` or inside
 * it, asked of its own root so a shadow tree answers for itself. Without
 * `elementFromPoint` (jsdom) nothing can be shown covered.
 */
const uncovered = function uncovered(element: Element): boolean {
	const root = element.getRootNode() as Document | ShadowRoot;
	if (typeof root.elementFromPoint !== 'function') {
		return true;
	}
	const rect = element.getBoundingClientRect();
	const view = element.ownerDocument.defaultView;
	const x = Math.min(
		Math.max(rect.left + rect.width / 2, 0),
		(view?.innerWidth ?? rect.right) - 1
	);
	const y = Math.min(
		Math.max(rect.top + rect.height / 2, 0),
		(view?.innerHeight ?? rect.bottom) - 1
	);
	const hit = root.elementFromPoint(x, y);
	return hit !== null && (hit === element || element.contains(hit));
};

/**
 * The browser adapter. Without `IntersectionObserver` nothing can show an
 * element was seen, so nothing is delivered.
 */
export const createDomAdapter = function createDomAdapter(): SurfaceAdapter {
	return {
		narrow: () =>
			typeof matchMedia === 'function'
				? matchMedia(`(max-width: ${SHEET_BELOW_PX - 1}px)`).matches
				: undefined,
		observeVisible(element, visible) {
			if (typeof IntersectionObserver === 'undefined') {
				return () => undefined;
			}
			let ratio = 0;
			let cancelFrame: (() => void) | undefined;
			let disconnect = (): void => undefined;
			const check = () => {
				cancelFrame = undefined;
				if (ratio < HALF || !element.isConnected) {
					return;
				}
				if (rendered(element) && uncovered(element)) {
					disconnect();
					visible();
					return;
				}
				cancelFrame = nextFrame(check);
			};
			const observer = new IntersectionObserver(
				(entries) => {
					ratio = entries.at(-1)?.intersectionRatio ?? ratio;
					if (ratio >= HALF) {
						cancelFrame ??= nextFrame(check);
					} else {
						cancelFrame?.();
						cancelFrame = undefined;
					}
				},
				{ threshold: HALF }
			);
			disconnect = () => observer.disconnect();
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
