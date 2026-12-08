import type { JSX } from '@solidjs/web';

/** The string an ARIA state attribute takes for a boolean. */
export const ariaBoolean = function ariaBoolean(
	value: boolean
): 'true' | 'false' {
	return value ? 'true' : 'false';
};

/**
 * Calls an event handler a caller passed as a prop, in either form Solid
 * accepts: a function, or a `[handler, data]` pair.
 *
 * @internal
 */
export const callHandler = function callHandler<
	Target extends Element,
	Fired extends Event,
>(
	handler: JSX.EventHandlerUnion<Target, Fired> | undefined,
	event: Fired & { currentTarget: Target; target: Element }
): void {
	if (typeof handler === 'function') {
		handler(event);
	} else if (handler) {
		handler[0](handler[1], event);
	}
};

/**
 * Hands an element to a `ref` a caller passed as a prop: a callback, or an
 * array of them.
 *
 * @internal
 */
export const applyRef = function applyRef<Target>(
	ref: JSX.Ref<Target> | undefined,
	element: Target
): void {
	if (typeof ref === 'function') {
		(ref as JSX.RefCallback<Target>)(element);
	} else if (Array.isArray(ref)) {
		for (const entry of ref as JSX.Ref<Target>[]) {
			applyRef(entry, element);
		}
	}
};
