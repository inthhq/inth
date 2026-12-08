import {
	createInitialDragState,
	createTriggerDrag,
	getPersistedPosition,
	onSnapEnd,
} from '@inth/sdk/ui/utils/trigger-utils';
import type {
	CornerPosition,
	DragState,
	TriggerDrag,
} from '@inth/sdk/ui/utils/trigger-utils';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';
import type { Accessor } from 'solid-js';

import { read } from '../../utils/accessors';
import type { MaybeAccessor } from '../../utils/accessors';

/** Options for {@link useDraggable}. */
export interface UseDraggableOptions {
	/**
	 * The corner to start in, or an accessor of it.
	 *
	 * @defaultValue 'bottom-right'
	 */
	defaultPosition?: MaybeAccessor<CornerPosition | undefined>;
	/**
	 * Keep the corner in `localStorage`, or an accessor of that.
	 *
	 * @defaultValue true
	 */
	persistPosition?: MaybeAccessor<boolean | undefined>;
	/** Called with the corner a drag ends in, when it differs. */
	onPositionChange?: (position: CornerPosition) => void;
}

/** The pointer handlers a draggable element takes. */
export interface DraggableHandlers {
	onPointerDown: JSX.EventHandler<HTMLElement, PointerEvent>;
	onPointerMove: JSX.EventHandler<HTMLElement, PointerEvent>;
	onPointerUp: JSX.EventHandler<HTMLElement, PointerEvent>;
	onPointerCancel: JSX.EventHandler<HTMLElement, PointerEvent>;
}

/** What {@link useDraggable} returns. */
export interface UseDraggableReturn {
	/** The corner the element sits in. */
	corner: Accessor<CornerPosition>;
	/** Whether a drag is in progress. */
	isDragging: Accessor<boolean>;
	/** Whether the element is moving to a new corner, for the animation. */
	isSnapping: Accessor<boolean>;
	/**
	 * Whether a click ends a drag and asks for nothing. Call it from each
	 * click handler; it spends the guard.
	 */
	endsDrag: TriggerDrag['endsDrag'];
	/** The handlers to put on the draggable element. */
	handlers: DraggableHandlers;
	/** The transform that follows the pointer; `undefined` between drags. */
	dragStyle: Accessor<JSX.CSSProperties | undefined>;
}

/**
 * Makes an element draggable between the corners of the viewport. The
 * corner comes from `localStorage` when one is saved there, else from
 * `defaultPosition`.
 *
 * @example
 * ```tsx
 * const drag = useDraggable({ defaultPosition: 'bottom-right' });
 * <button
 *   {...drag.handlers}
 *   style={drag.dragStyle()}
 *   class={[styles.button, styles[drag.corner()]]}
 * >
 *   Drag me
 * </button>;
 * ```
 */
export const useDraggable = function useDraggable(
	options: UseDraggableOptions = {}
): UseDraggableReturn {
	const persists = () => read(options.persistPosition) ?? true;
	const [corner, setCorner] = createSignal<CornerPosition>(() => {
		const persisted =
			persists() && typeof window !== 'undefined'
				? getPersistedPosition()
				: null;
		return persisted ?? read(options.defaultPosition) ?? 'bottom-right';
	});
	const [dragState, setDragState] = createSignal<DragState>(
		createInitialDragState()
	);
	const [isSnapping, setIsSnapping] = createSignal(false);
	// The element the handlers sit on, which carries the snapping class.
	let snapElement: HTMLElement | undefined;
	// A setter shows in `corner()` only after the next flush, and a second
	// drag can start before it.
	let latestCorner: CornerPosition | undefined;
	createEffect(corner, (next) => {
		latestCorner = next;
	});

	let drag: TriggerDrag | undefined;
	// Created on first use, from an event handler.
	const getDrag = (): TriggerDrag => {
		drag ??= createTriggerDrag({
			corner: () => latestCorner ?? corner(),
			onCorner: (next) => {
				latestCorner = next;
				setIsSnapping(true);
				setCorner(next);
				options.onPositionChange?.(next);
			},
			onDrag: (state) => {
				setDragState(state);
			},
			persist: persists,
		});
		return drag;
	};

	createEffect(isSnapping, (snapping) => {
		if (!(snapping && snapElement)) {
			return;
		}
		return onSnapEnd(snapElement, () => setIsSnapping(false));
	});

	return {
		corner,
		dragStyle: () => {
			const state = dragState();
			return state.isDragging
				? {
						transform: `translate(${state.currentX - state.startX}px, ${state.currentY - state.startY}px)`,
						transition: 'none',
					}
				: undefined;
		},
		endsDrag: (event) => getDrag().endsDrag(event),
		handlers: {
			onPointerCancel: () => getDrag().pointerCancel(),
			onPointerDown: (event) => {
				if (event.button === 0) {
					snapElement = event.currentTarget;
					setIsSnapping(false);
				}
				getDrag().pointerDown(event);
			},
			onPointerMove: (event) => getDrag().pointerMove(event),
			onPointerUp: (event) => getDrag().pointerUp(event),
		},
		isDragging: () => dragState().isDragging,
		isSnapping,
	};
};
