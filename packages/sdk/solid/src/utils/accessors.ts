import { isServer } from '@solidjs/web';
import { createSignal, isHydrating, onCleanup, onSettled } from 'solid-js';
import type { Accessor } from 'solid-js';

/**
 * A value, or an accessor of one. Hooks take either, so a caller can pass
 * `props.category` through `() => props.category` and stay reactive.
 */
export type MaybeAccessor<Value> = Value | Accessor<Value>;

/** Reads a {@link MaybeAccessor}. A function value is always an accessor. */
export const read = function read<Value>(value: MaybeAccessor<Value>): Value {
	return typeof value === 'function' ? (value as Accessor<Value>)() : value;
};

/**
 * A signal over an external store. It subscribes in the browser for the
 * life of the calling owner; a server render reads the store once.
 *
 * Pass `getServerSnapshot` for a store the server cannot read, such as a
 * media query. While the page hydrates the signal then holds the value the
 * server rendered with, and moves to the browser's value once hydration has
 * settled. Without it the browser would hydrate a different tree from the
 * one in the HTML.
 *
 * @param subscribe - Calls the listener on every store change.
 * @param getSnapshot - The store's current value.
 * @param equals - Keeps the previous value when the next one is equal.
 * @param getServerSnapshot - The value a server render reads, and the
 *   value while the page hydrates.
 * @internal
 */
export const fromStore = function fromStore<Value>(
	subscribe: (listener: () => void) => () => void,
	getSnapshot: () => Value,
	equals?: (previous: Value, next: Value) => boolean,
	getServerSnapshot?: () => Value
): Accessor<Value> {
	// Boxed, because a signal treats a function value as an updater.
	let latest =
		getServerSnapshot && (isServer || isHydrating())
			? getServerSnapshot()
			: getSnapshot();
	const [box, setBox] = createSignal({ value: latest }, { ownedWrite: true });
	const value = () => box().value;
	const sync = () => {
		const next = getSnapshot();
		if (Object.is(latest, next) || equals?.(latest, next)) {
			return;
		}
		latest = next;
		setBox({ value: next });
	};
	if (getServerSnapshot) {
		// On both sides, so the owners after it get the same hydration ids on
		// the server and in the browser. The callback runs only in the browser.
		onSettled(sync);
	}
	if (isServer) {
		return value;
	}
	const unsubscribe = subscribe(sync);
	onCleanup(unsubscribe);
	return value;
};
