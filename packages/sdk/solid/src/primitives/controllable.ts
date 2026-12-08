import { createMemo, createSignal } from 'solid-js';
import type { Accessor } from 'solid-js';

/** What {@link createControllable} reads from a component's props. */
export interface ControllableOptions<Value> {
	/** The controlling prop. `undefined` leaves the state to the primitive. */
	value: Accessor<Value | undefined>;
	/** The state an uncontrolled primitive starts with. */
	defaultValue: Accessor<Value>;
	/** Called with every value the primitive asks for. */
	onChange?: (value: Value) => void;
}

/**
 * State a prop can control. While `value` is `undefined` the primitive
 * keeps its own state, starting at `defaultValue`. Once `value` is set the
 * state follows it, and the setter only reports the requested value through
 * `onChange`.
 *
 * @returns The current value and a setter.
 * @internal
 */
export const createControllable = function createControllable<Value>(
	options: ControllableOptions<Value>
): [Accessor<Value>, (next: Value) => void] {
	const [uncontrolled, setUncontrolled] = createSignal<Value>(() =>
		options.defaultValue()
	);
	const current = createMemo<Value>(() => {
		const controlled = options.value();
		return controlled === undefined ? uncontrolled() : controlled;
	});
	const set = (next: Value): void => {
		if (options.value() === undefined) {
			setUncontrolled(() => next);
		}
		options.onChange?.(next);
	};
	return [current, set];
};
