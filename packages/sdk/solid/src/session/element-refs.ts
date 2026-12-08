import type { SurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { createEffect, createMemo, useContext } from 'solid-js';

import { ConsentContext } from '../context';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/** A `ref` callback for one element. */
export type ElementRef = (element: Element) => void;

/** The element-binding refs of the calling component. */
export interface SessionRefs {
	/**
	 * A `ref` that binds its element to `control` for the render check.
	 * `undefined` binds nothing.
	 */
	bind: (control: MaybeAccessor<string | undefined>) => ElementRef;
	/**
	 * A `ref` that delivers `carrier`'s notices once its element is
	 * visible, and binds the element to `control` when given. An
	 * `undefined` carrier or control leaves that half out.
	 */
	carrier: (
		carrier: MaybeAccessor<CarrierId | undefined>,
		control?: MaybeAccessor<string | undefined>
	) => ElementRef;
}

/**
 * A `ref` that runs `attach` for its element and the value `source`
 * returns, again whenever that value or the element changes, and undoes it
 * when the calling owner is disposed. `null` attaches nothing.
 *
 * Call it in a component body. It creates an effect, which Solid refuses
 * inside a `ref` callback, and a `ref={...}` prop of a component is read
 * there.
 *
 * @internal
 */
export const createElementRef = function createElementRef<Value>(
	source: () => Value | null,
	attach: (element: Element, value: Value) => (() => void) | undefined
): ElementRef {
	let element: Element | undefined;
	let current: Value | null = null;
	let release: (() => void) | undefined;
	const detach = (): void => {
		release?.();
		release = undefined;
	};
	const sync = (): void => {
		detach();
		if (element && current !== null) {
			release = attach(element, current);
		}
	};
	// The effect runs after render, once `ref` has handed over the element.
	createEffect(source, (value) => {
		current = value;
		sync();
		return () => {
			current = null;
			detach();
		};
	});
	return (node) => {
		if (node === element) {
			return;
		}
		element = node;
		// A branch that swapped the element while the value stayed.
		if (current !== null) {
			sync();
		}
	};
};

/**
 * Element-binding refs over the session's controller: binding for the
 * render check (`controller.bind`) and delivery for a notice carrier
 * (`controller.observe`). Each ref follows the controller and its control
 * id, so an envelope that arrives after the element still binds it, and
 * releases when its element's owner is disposed.
 *
 * Create each ref in a component body and pass the result to `ref`:
 * `const bind = refs.bind(...)`, then `ref={bind}`. Solid refuses to
 * create an effect inside a `ref` callback, which is where a component
 * reads a `ref={refs.bind(...)}` prop. One ref serves one element at a
 * time.
 *
 * Outside an `InthProvider` the refs bind nothing.
 *
 * @example
 * ```tsx
 * const refs = useSessionRefs();
 * const bind = refs.bind(() => props.control);
 * <button ref={bind} data-inth-control={props.control} />;
 * ```
 */
export const useSessionRefs = function useSessionRefs(): SessionRefs {
	const context = useContext(ConsentContext);
	const controller = createMemo<SurfaceController | undefined>(
		() => context?.sessionSurface()?.controller
	);
	// Memos of the ids, so a ref rebinds only when its id or the controller
	// changes, not on every state the surface publishes.
	return {
		bind: (control) => {
			const id = createMemo(() => read(control));
			return createElementRef(
				() => {
					const current = controller();
					const bound = id();
					return current && bound !== undefined ? { bound, current } : null;
				},
				(element, { bound, current }) => current.bind(bound, element)
			);
		},
		carrier: (carrier, control) => {
			const carrierId = createMemo(() => read(carrier));
			const id = createMemo(() => read(control));
			return createElementRef(
				() => {
					const current = controller();
					const observed = carrierId();
					const bound = id();
					return current && (observed !== undefined || bound !== undefined)
						? { bound, current, observed }
						: null;
				},
				(element, { bound, current, observed }) => {
					const unbind =
						bound === undefined ? undefined : current.bind(bound, element);
					const stop =
						observed === undefined
							? undefined
							: current.observe(observed, element);
					return () => {
						unbind?.();
						stop?.();
					};
				}
			);
		},
	};
};
