/**
 * Focus placement when a consent prompt's options panel opens (Customize or
 * reopened settings).
 *
 * - Pointer activation (mouse/touch/pen): focuses the panel container itself
 *   (with `tabindex="-1"` and no focus ring) so no category control lights up
 *   with a focus ring, while Tab steps straight into the first control and
 *   Escape / focus traps stay inside the panel instead of dropping to `<body>`.
 * - Keyboard activation (Enter/Space, or programmatic/AT click with no pointer
 *   gesture): focuses the first tabbable control inside the panel so keyboard
 *   users land immediately on the first interactive option.
 *
 * @packageDocumentation
 */

import { tabbableElements } from '../../utils/dom';
import { deepActiveElement } from './composed-tree.model';

/** Input modality that triggered a surface interaction. */
export type FocusModality = 'keyboard' | 'pointer';

/** Options for {@link focusExpandedPanel}. */
export interface FocusExpandedPanelOptions {
	/** Returns the panel container holding the expanded options (e.g. scroll area or expand panel). */
	container: () => HTMLElement | null | undefined;
	/** Optional fallback container (e.g. the card) when the panel cannot take focus. */
	fallback?: () => HTMLElement | null | undefined;
	/** Stop retrying once this returns `true`. */
	isCancelled?: () => boolean;
	/** Whether the panel was opened by `'pointer'` or `'keyboard'`. */
	modality: FocusModality;
}

const MAX_FOCUS_FRAMES = 20;

const MODIFIER_KEYS = new Set([
	'Alt',
	'AltGraph',
	'CapsLock',
	'Control',
	'Meta',
	'NumLock',
	'ScrollLock',
	'Shift',
]);

interface ModalityState {
	current: FocusModality;
}

const modalities = new WeakMap<Document, ModalityState>();

const isPointerClickEvent = (event: {
	detail?: number;
	pointerType?: string;
}): boolean =>
	(typeof event.detail === 'number' && event.detail > 0) ||
	(typeof event.pointerType === 'string' && event.pointerType !== '');

const ensureModality = (doc: Document): ModalityState => {
	const existing = modalities.get(doc);
	if (existing) {
		return existing;
	}
	const state: ModalityState = { current: 'keyboard' };
	modalities.set(doc, state);

	const markPointer = () => {
		state.current = 'pointer';
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (
			event.metaKey ||
			event.ctrlKey ||
			event.altKey ||
			MODIFIER_KEYS.has(event.key)
		) {
			return;
		}
		state.current = 'keyboard';
	};
	const onClick = (event: MouseEvent) => {
		state.current = isPointerClickEvent(event as PointerEvent)
			? 'pointer'
			: 'keyboard';
	};

	doc.addEventListener('pointerdown', markPointer, true);
	doc.addEventListener('mousedown', markPointer, true);
	doc.addEventListener('touchstart', markPointer, true);
	doc.addEventListener('keydown', onKeyDown, true);
	doc.addEventListener('click', onClick, true);
	return state;
};

if (typeof document !== 'undefined') {
	ensureModality(document);
}

/**
 * Returns the input modality (`'pointer'` or `'keyboard'`) for the current
 * activation. Pass the triggering click/UI event when available so pointer
 * clicks are detected even for synthetic events or framed documents.
 */
export const readFocusModality = function readFocusModality(
	event?:
		| Event
		| {
				detail?: number;
				nativeEvent?: Event;
				pointerType?: string;
				type?: string;
		  }
		| null,
	doc: Document | undefined = typeof document === 'undefined'
		? undefined
		: document
): FocusModality {
	if (event) {
		const raw =
			'nativeEvent' in event && event.nativeEvent ? event.nativeEvent : event;
		if ('detail' in raw && typeof raw.detail === 'number') {
			if (isPointerClickEvent(raw as PointerEvent)) {
				return 'pointer';
			}
			if ('type' in raw && raw.type === 'click') {
				return 'keyboard';
			}
		}
	}
	return doc ? ensureModality(doc).current : 'keyboard';
};

const focusProgrammatically = (element: HTMLElement): void => {
	if (!element.hasAttribute('tabindex') && element.tabIndex < 0) {
		element.tabIndex = -1;
	}
	element.focus({ preventScroll: true });
};

const hasUserMovedFocus = (
	doc: Document,
	initialActive: Element | null,
	container: HTMLElement | null | undefined,
	fallback: HTMLElement | null | undefined
): boolean => {
	const active = deepActiveElement(doc);
	return !(
		active === null ||
		active === doc.body ||
		active === doc.documentElement ||
		active === initialActive ||
		active === container ||
		active === fallback
	);
};

const tryPointerFocus = (
	doc: Document,
	container: HTMLElement | null | undefined,
	fallback: HTMLElement | null | undefined,
	isLastFrame: boolean
): boolean => {
	if (container?.isConnected) {
		focusProgrammatically(container);
		if (deepActiveElement(doc) === container) {
			return true;
		}
	}
	if (isLastFrame && fallback?.isConnected) {
		focusProgrammatically(fallback);
		return true;
	}
	return false;
};

const tryKeyboardFocus = (
	doc: Document,
	container: HTMLElement | null | undefined,
	fallback: HTMLElement | null | undefined,
	frames: number
): boolean => {
	const first = container ? tabbableElements(container)[0] : undefined;
	if (first) {
		first.focus({ preventScroll: true });
		return deepActiveElement(doc) === first;
	}
	if (frames === 0 && container?.isConnected) {
		// Keep focus inside the panel on frame 0 while waiting for controls to
		// become visible (or when the panel has no tabbable controls at all).
		focusProgrammatically(container);
		return false;
	}
	if (frames >= MAX_FOCUS_FRAMES - 1) {
		const rest = container?.isConnected ? container : fallback;
		if (rest?.isConnected) {
			focusProgrammatically(rest);
		}
		return true;
	}
	return false;
};

/**
 * Moves focus into an expanded options panel, retrying for a few animation
 * frames while its rules and visibility settle.
 *
 * Returns a cancel function that stops any pending retry frames.
 */
export const focusExpandedPanel = function focusExpandedPanel(
	options: FocusExpandedPanelOptions
): () => void {
	let cancelled = false;
	let frames = 0;
	let handle = 0;
	const initialActive =
		typeof document === 'undefined' ? null : deepActiveElement(document);

	const attempt = () => {
		if (cancelled || options.isCancelled?.()) {
			return;
		}
		const container = options.container();
		const fallback = options.fallback?.();
		const doc =
			container?.ownerDocument ??
			fallback?.ownerDocument ??
			(typeof document === 'undefined' ? null : document);
		if (
			!doc ||
			(frames > 0 && hasUserMovedFocus(doc, initialActive, container, fallback))
		) {
			return;
		}

		const done =
			options.modality === 'pointer'
				? tryPointerFocus(
						doc,
						container,
						fallback,
						frames >= MAX_FOCUS_FRAMES - 1
					)
				: tryKeyboardFocus(doc, container, fallback, frames);
		if (done) {
			return;
		}
		frames += 1;
		if (
			frames < MAX_FOCUS_FRAMES &&
			typeof requestAnimationFrame === 'function'
		) {
			handle = requestAnimationFrame(attempt);
		}
	};

	attempt();

	return () => {
		cancelled = true;
		if (handle && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(handle);
		}
	};
};
