import { isServer } from '@solidjs/web';
import { createSignal, onCleanup } from 'solid-js';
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
 * @param subscribe - Calls the listener on every store change.
 * @param getSnapshot - The store's current value.
 * @param equals - Keeps the previous value when the next one is equal.
 * @internal
 */
export const fromStore = function fromStore<Value>(
	subscribe: (listener: () => void) => () => void,
	getSnapshot: () => Value,
	equals?: (previous: Value, next: Value) => boolean
): Accessor<Value> {
	// Boxed, because a signal treats a function value as an updater.
	let latest = getSnapshot();
	const [box, setBox] = createSignal({ value: latest }, { ownedWrite: true });
	const value = () => box().value;
	if (isServer) {
		return value;
	}
	const sync = () => {
		const next = getSnapshot();
		if (Object.is(latest, next) || equals?.(latest, next)) {
			return;
		}
		latest = next;
		setBox({ value: next });
	};
	const unsubscribe = subscribe(sync);
	onCleanup(unsubscribe);
	return value;
};
