/**
 * The DOM side of the stock surfaces (impl/sdk.md §4.6): render-check
 * binding and the visibility a notice's delivery waits for. The controller
 * reaches the DOM only through a {@link SurfaceAdapter}, so its state stays
 * a pure projection of the session and a framework can bring its own.
 */

import { PHONE_LAYOUT_QUERY } from '@inth/sdk-core/surface-state';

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
	/**
	 * Calls `visible` once `element` is conspicuously rendered in the DOM
	 * (connected, not hidden by `hidden`/`display`/`visibility`/`opacity`/
	 * `inert`/`aria-hidden`, and non-zero layout box in a browser layout
	 * engine), without requiring the visitor to scroll it into the viewport.
	 * Used for persistent footer/header links such as Notice at Collection
	 * (11 CCR § 7012(c)(1)). Falls back to `observeVisible` when omitted.
	 * Never synchronous.
	 */
	observeRendered?: (element: Element, visible: () => void) => () => void;
	/** Runs `run` after `ms`. */
	schedule: (run: () => void, ms: number) => () => void;
	/** Calls `listener` with the viewport width whenever it changes. */
	watchViewport: (listener: (width: number) => void) => () => void;
	/** The viewport width now, read only after first paint. */
	viewportWidth: () => number | undefined;
	/**
	 * Whether the viewport renders the phone layout now, by
	 * `PHONE_LAYOUT_QUERY` as the stock banner does; `undefined` without
	 * `matchMedia`.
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

/** Whether nothing hides `element` (§4.6 visible: hidden attr, display, visibility, opacity, inert, aria-hidden). */
const rendered = function rendered(element: Element): boolean {
	if (element.closest('[hidden],[inert],[aria-hidden="true"]')) {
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

const MIN_CONSPICUOUS_PX = 4;

const parentAcrossShadow = function parentAcrossShadow(
	el: Element
): Element | null {
	if (el.parentElement) {
		return el.parentElement;
	}
	const root = el.getRootNode();
	return typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot
		? root.host
		: null;
};

const isOverflowHidden = (value: string): boolean =>
	value === 'hidden' || value === 'clip';

const isClippedByAncestor = function isClippedByAncestor(
	rect: DOMRect,
	ancestor: Element,
	doc: Document
): boolean {
	const style = getComputedStyle(ancestor);
	const clippedX =
		isOverflowHidden(style.overflow) || isOverflowHidden(style.overflowX);
	const clippedY =
		isOverflowHidden(style.overflow) || isOverflowHidden(style.overflowY);
	if (!(clippedX || clippedY)) {
		return false;
	}
	const parentRect = ancestor.getBoundingClientRect();
	if (
		parentRect.width < MIN_CONSPICUOUS_PX ||
		parentRect.height < MIN_CONSPICUOUS_PX
	) {
		return true;
	}
	// Skip document root/body bounds so a footer below the fold is never
	// rejected when a page sets `overflow-x: hidden` on body/html.
	if (ancestor === doc.documentElement || ancestor === doc.body) {
		return false;
	}
	const outsideX =
		clippedX &&
		(rect.right <= parentRect.left || rect.left >= parentRect.right);
	const outsideY =
		clippedY &&
		(rect.bottom <= parentRect.top || rect.top >= parentRect.bottom);
	return outsideX || outsideY;
};

/**
 * Whether `element` has a conspicuous layout box in a browser with layout
 * (at least 4x4 px so 1x1 `sr-only` links fail, and not clipped out of sight
 * by an `overflow: hidden|clip` ancestor). Environments without
 * `elementFromPoint` (jsdom) have no layout engine and return `0x0` for every
 * box, so they rely on `isConnected` and `rendered()`.
 */
const hasLayoutBox = function hasLayoutBox(element: Element): boolean {
	const root = element.getRootNode() as Document | ShadowRoot;
	if (typeof root.elementFromPoint !== 'function') {
		return true;
	}
	const rect = element.getBoundingClientRect();
	if (rect.width < MIN_CONSPICUOUS_PX || rect.height < MIN_CONSPICUOUS_PX) {
		return false;
	}
	const doc = element.ownerDocument;
	for (let at = parentAcrossShadow(element); at; at = parentAcrossShadow(at)) {
		if (isClippedByAncestor(rect, at, doc)) {
			return false;
		}
	}
	return true;
};

const HALF = 0.5;

const rectUncovered = function rectUncovered(
	element: Element,
	root: Document | ShadowRoot,
	rect: DOMRect
): boolean {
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
 * Whether the topmost element at `element`'s centre (or any line-box centre
 * when an inline element wraps across lines) is `element` or inside it,
 * asked of its own root so a shadow tree answers for itself. Without
 * `elementFromPoint` (jsdom) nothing can be shown covered.
 */
const uncovered = function uncovered(element: Element): boolean {
	const root = element.getRootNode() as Document | ShadowRoot;
	if (typeof root.elementFromPoint !== 'function') {
		return true;
	}
	const clientRects =
		typeof element.getClientRects === 'function'
			? [...element.getClientRects()].filter(
					(rect) => rect.width > 0 && rect.height > 0
				)
			: [];
	const rects =
		clientRects.length > 0 ? clientRects : [element.getBoundingClientRect()];
	return rects.some((rect) => rectUncovered(element, root, rect));
};

/**
 * The browser adapter. Without `IntersectionObserver` nothing can show an
 * element was seen, so nothing is delivered.
 */
export const createDomAdapter = function createDomAdapter(): SurfaceAdapter {
	return {
		narrow: () =>
			typeof matchMedia === 'function'
				? matchMedia(PHONE_LAYOUT_QUERY).matches
				: undefined,
		observeRendered(element, visible) {
			let stopped = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			let delay = 250;
			let resizeObserver: ResizeObserver | undefined;
			const stopAll = () => {
				stopped = true;
				if (timer !== undefined) {
					clearTimeout(timer);
					timer = undefined;
				}
				resizeObserver?.disconnect();
				resizeObserver = undefined;
			};
			const check = () => {
				if (timer !== undefined) {
					clearTimeout(timer);
					timer = undefined;
				}
				if (stopped) {
					return;
				}
				if (element.isConnected && rendered(element) && hasLayoutBox(element)) {
					stopAll();
					visible();
					return;
				}
				// Back off (250ms -> 1000ms) instead of spinning at 60fps while hidden.
				timer = setTimeout(check, delay);
				delay = Math.min(delay * 2, 1000);
			};
			// Initial async check via setTimeout(0) so background tabs (where rAF
			// pauses) still deliver conspicuously mounted links immediately.
			timer = setTimeout(check, 0);
			if (typeof ResizeObserver !== 'undefined') {
				resizeObserver = new ResizeObserver(() => {
					if (!stopped) {
						check();
					}
				});
				resizeObserver.observe(element);
			}
			return stopAll;
		},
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
