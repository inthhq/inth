/**
 * Stops a gated frame's source before the frame can request it. A
 * `MutationObserver` runs after the frame is connected or its `src` set,
 * when the browser has already started the request, so the blocker also
 * wraps the DOM calls that give a frame a source or connect it:
 *
 * - the `src` and `srcdoc` properties, and `setAttribute` and
 *   `setAttributeNS` with either name, on an iframe;
 * - `appendChild`, `insertBefore` and `replaceChild`, `append`, `prepend`
 *   and `replaceChildren` on elements, documents and fragments (a shadow
 *   root too), `before`, `after` and `replaceWith`, and
 *   `insertAdjacentElement`, for every iframe in the inserted nodes;
 * - `attachShadow`, so a blocker can observe the new root: an observer on
 *   the document sees nothing inside one.
 *
 * A held source goes to `data-src` and a held `srcdoc` to `data-srcdoc`,
 * as the blocker pauses them. Markup the parser inserts (the page's HTML,
 * `innerHTML`) can't be wrapped; there the observer is the fallback, so
 * such markup should carry `data-src`.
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

/** Where a paused `srcdoc` waits, as a paused source waits in `data-src`. */
export const PAUSED_SRCDOC_ATTRIBUTE = 'data-srcdoc';

/** Whether a blocker holds this frame's source now. */
export type FrameHold = (iframe: HTMLIFrameElement) => boolean;

/** Told of each shadow root the page attaches while a blocker runs. */
export type ShadowRootListener = (root: ShadowRoot) => void;

const holds = new Set<FrameHold>();
const shadowListeners = new Set<ShadowRootListener>();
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

type SourceName = 'src' | 'srcdoc';

const HELD_IN: Record<SourceName, string> = {
	src: 'data-src',
	srcdoc: PAUSED_SRCDOC_ATTRIBUTE,
};

const sourceName = (name: string): SourceName | null => {
	const lower = name.toLowerCase();
	return lower === 'src' || lower === 'srcdoc' ? lower : null;
};

/**
 * Keep a `src` or `srcdoc` value where the blocker holds it; `replace`
 * when it is the newest one.
 */
const pause = (
	iframe: HTMLIFrameElement,
	name: SourceName,
	value: string,
	replace: boolean
): void => {
	passThrough(() => {
		if (replace || iframe.getAttribute(HELD_IN[name]) === null) {
			iframe.setAttribute(HELD_IN[name], value);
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
		for (const name of ['src', 'srcdoc'] as const) {
			const value = iframe.getAttribute(name);
			if (value !== null && (name === 'srcdoc' || value) && isHeld(iframe)) {
				pause(iframe, name, value, false);
				passThrough(() => iframe.removeAttribute(name));
			}
		}
	}
};

/** A node type whose prototype carries DOM insertion methods. */
type InsertionOwner =
	| CharacterData
	| Document
	| DocumentFragment
	| DocumentType
	| Element;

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

	for (const name of ['src', 'srcdoc'] as const) {
		const property = Object.getOwnPropertyDescriptor(
			HTMLIFrameElement.prototype,
			name
		);
		if (!(property?.set && property.configurable)) {
			continue;
		}
		const setValue = property.set;
		const guarded: PropertyDescriptor = {
			...property,
			set(this: HTMLIFrameElement, value: string) {
				if (isHeld(this)) {
					pause(this, name, String(value), true);
					return;
				}
				setValue.call(this, value);
			},
		};
		Object.defineProperty(HTMLIFrameElement.prototype, name, guarded);
		undo.push(() => {
			if (
				Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, name)
					?.set === guarded.set
			) {
				Object.defineProperty(HTMLIFrameElement.prototype, name, property);
			}
		});
	}

	wrap(
		Element.prototype,
		'setAttribute',
		(original) =>
			function setAttribute(this: Element, name: string, value: string) {
				const held = isIframe(this) ? sourceName(name) : null;
				if (held && isHeld(this as HTMLIFrameElement)) {
					pause(this as HTMLIFrameElement, held, String(value), true);
					return;
				}
				original.call(this, name, value);
			}
	);
	wrap(
		Element.prototype,
		'setAttributeNS',
		(original) =>
			function setAttributeNS(
				this: Element,
				namespace: string | null,
				name: string,
				value: string
			) {
				const held = isIframe(this) && !namespace ? sourceName(name) : null;
				if (held && isHeld(this as HTMLIFrameElement)) {
					pause(this as HTMLIFrameElement, held, String(value), true);
					return;
				}
				original.call(this, namespace, name, value);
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
	const wrapEach = (target: InsertionOwner, keys: readonly string[]): void => {
		for (const key of keys) {
			wrap(
				target as unknown as Record<string, unknown>,
				key,
				(original) =>
					function insert(this: unknown, ...nodes: (Node | string)[]) {
						for (const node of nodes) {
							holdInserted(node);
						}
						(original as (...args: unknown[]) => void).apply(this, nodes);
					}
			);
		}
	};
	const parents = [Element, Document, DocumentFragment];
	for (const parent of parents) {
		if (typeof parent !== 'undefined') {
			wrapEach(parent.prototype, ['append', 'prepend', 'replaceChildren']);
		}
	}
	const children = [Element, CharacterData, DocumentType];
	for (const child of children) {
		if (typeof child !== 'undefined') {
			wrapEach(child.prototype, ['before', 'after', 'replaceWith']);
		}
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
	wrap(
		Element.prototype,
		'attachShadow',
		(original) =>
			function attachShadow(this: Element, init: ShadowRootInit) {
				const root = original.call(this, init);
				for (const listener of shadowListeners) {
					listener(root);
				}
				return root;
			}
	);

	return () => {
		for (const step of undo.reverse()) {
			step();
		}
	};
};

/**
 * Hold gated frames' sources until `hold` lets them through, and tell
 * `onShadowRoot` of each shadow root attached meanwhile. Returns the
 * function that stops.
 */
export const guardFrames = function guardFrames(
	hold: FrameHold,
	onShadowRoot?: ShadowRootListener
): () => void {
	if (
		typeof HTMLIFrameElement === 'undefined' ||
		typeof Element === 'undefined' ||
		typeof Node === 'undefined'
	) {
		return () => undefined;
	}
	holds.add(hold);
	if (onShadowRoot) {
		shadowListeners.add(onShadowRoot);
	}
	restore ??= install();
	return () => {
		holds.delete(hold);
		if (onShadowRoot) {
			shadowListeners.delete(onShadowRoot);
		}
		if (holds.size === 0) {
			restore?.();
			restore = null;
		}
	};
};
