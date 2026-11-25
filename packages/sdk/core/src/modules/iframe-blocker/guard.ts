/**
 * Stops a gated frame's source before the frame can request it. A
 * `MutationObserver` runs after the frame is connected or its `src` set,
 * when the browser has already started the request, so the blocker also
 * wraps the DOM calls that give a frame a source or connect it:
 *
 * - the `src` property and `setAttribute('src', …)` on an iframe;
 * - `appendChild`, `insertBefore` and `replaceChild`, and `append`,
 *   `prepend`, `before`, `after`, `replaceWith` and
 *   `insertAdjacentElement`, for every iframe in the inserted nodes.
 *
 * A held source goes to `data-src`, as the blocker pauses it. Markup the
 * parser inserts (the page's HTML, `innerHTML`) can't be wrapped; there the
 * observer is the fallback, so such markup should carry `data-src`.
 *
 * Shared by every blocker on the page: the wrappers are installed with the
 * first and removed with the last.
 */

/**
 * Marks an iframe the blocker paused, as opposed to one whose author uses
 * `data-src` for their own lazy loading. Only a marked iframe is restored
 * when its last gate attribute is removed.
 */
export const PAUSED_ATTRIBUTE = 'data-inth-paused';

/** Whether a blocker holds this frame's source now. */
export type FrameHold = (iframe: HTMLIFrameElement) => boolean;

const holds = new Set<FrameHold>();
let restore: (() => void) | null = null;
let passing = 0;

const isIframe = (node: unknown): node is HTMLIFrameElement =>
	typeof HTMLIFrameElement !== 'undefined' && node instanceof HTMLIFrameElement;

const isHeld = (iframe: HTMLIFrameElement): boolean => {
	if (passing > 0) {
		return false;
	}
	for (const hold of holds) {
		try {
			if (hold(iframe)) {
				return true;
			}
		} catch {
			// A frame page script can't read can't be held either.
		}
	}
	return false;
};

/** Run `write` without holding the sources it sets. */
export const passThrough = function passThrough(write: () => void): void {
	passing += 1;
	try {
		write();
	} finally {
		passing -= 1;
	}
};

/** Keep `source` in `data-src`; `replace` when it is the newest source. */
const pause = (
	iframe: HTMLIFrameElement,
	source: string,
	replace: boolean
): void => {
	passThrough(() => {
		if (replace || !iframe.getAttribute('data-src')) {
			iframe.setAttribute('data-src', source);
		}
		iframe.setAttribute(PAUSED_ATTRIBUTE, '');
	});
};

/** Move the live source of every held frame in `node` to `data-src`. */
const holdInserted = (node: unknown): void => {
	if (holds.size === 0 || typeof node !== 'object' || node === null) {
		return;
	}
	const frames: HTMLIFrameElement[] = [];
	try {
		if (isIframe(node)) {
			frames.push(node);
		}
		if (
			'querySelectorAll' in node &&
			typeof node.querySelectorAll === 'function'
		) {
			frames.push(
				...Array.from(
					(node as ParentNode).querySelectorAll<HTMLIFrameElement>('iframe')
				)
			);
		}
	} catch {
		return;
	}
	for (const iframe of frames) {
		const source = iframe.getAttribute('src');
		if (source && isHeld(iframe)) {
			pause(iframe, source, false);
			passThrough(() => iframe.removeAttribute('src'));
		}
	}
};

const install = (): (() => void) => {
	const undo: (() => void)[] = [];
	const wrap = <T extends object, K extends keyof T>(
		target: T,
		key: K,
		wrapper: (original: T[K]) => T[K]
	): void => {
		const original = target[key];
		if (typeof original !== 'function') {
			return;
		}
		const wrapped = wrapper(original);
		target[key] = wrapped;
		undo.push(() => {
			if (target[key] === wrapped) {
				target[key] = original;
			}
		});
	};

	const srcProperty = Object.getOwnPropertyDescriptor(
		HTMLIFrameElement.prototype,
		'src'
	);
	if (srcProperty?.set && srcProperty.configurable) {
		const setSource = srcProperty.set;
		const guarded: PropertyDescriptor = {
			...srcProperty,
			set(this: HTMLIFrameElement, value: string) {
				if (isHeld(this)) {
					pause(this, String(value), true);
					return;
				}
				setSource.call(this, value);
			},
		};
		Object.defineProperty(HTMLIFrameElement.prototype, 'src', guarded);
		undo.push(() => {
			if (
				Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src')
					?.set === guarded.set
			) {
				Object.defineProperty(HTMLIFrameElement.prototype, 'src', srcProperty);
			}
		});
	}

	wrap(
		Element.prototype,
		'setAttribute',
		(original) =>
			function setAttribute(this: Element, name: string, value: string) {
				if (isIframe(this) && name.toLowerCase() === 'src' && isHeld(this)) {
					pause(this, String(value), true);
					return;
				}
				original.call(this, name, value);
			}
	);

	for (const key of ['appendChild', 'insertBefore', 'replaceChild'] as const) {
		wrap(
			Node.prototype,
			key,
			(original) =>
				function insert(this: Node, node: Node, ...rest: unknown[]) {
					holdInserted(node);
					return (original as (...args: unknown[]) => unknown).call(
						this,
						node,
						...rest
					);
				} as never
		);
	}
	for (const key of [
		'append',
		'prepend',
		'before',
		'after',
		'replaceWith',
	] as const) {
		wrap(
			Element.prototype,
			key,
			(original) =>
				function insert(this: Element, ...nodes: (Node | string)[]) {
					for (const node of nodes) {
						holdInserted(node);
					}
					(original as (...args: unknown[]) => void).apply(this, nodes);
				} as never
		);
	}
	wrap(
		Element.prototype,
		'insertAdjacentElement',
		(original) =>
			function insertAdjacentElement(
				this: Element,
				where: InsertPosition,
				element: Element
			) {
				holdInserted(element);
				return original.call(this, where, element);
			}
	);

	return () => {
		for (const step of undo.reverse()) {
			step();
		}
	};
};

/**
 * Hold gated frames' sources until `hold` lets them through. Returns the
 * function that stops.
 */
export const guardFrames = function guardFrames(hold: FrameHold): () => void {
	if (
		typeof HTMLIFrameElement === 'undefined' ||
		typeof Element === 'undefined' ||
		typeof Node === 'undefined'
	) {
		return () => undefined;
	}
	holds.add(hold);
	restore ??= install();
	return () => {
		holds.delete(hold);
		if (holds.size === 0) {
			restore?.();
			restore = null;
		}
	};
};
