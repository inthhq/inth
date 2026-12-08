import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { createFocusTrap } from './create-focus-trap';
import { applyRef } from './dom-props';

/** Props for {@link FocusScope}. */
export interface FocusScopeProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Keep Tab focus inside the scope. Defaults to `false`. */
	trapped?: boolean;
}

/**
 * A `div` that keeps Tab focus inside it while `trapped` is true, and
 * returns focus to where it was when the trap is released.
 *
 * @example
 * ```tsx
 * <FocusScope trapped={blocking()}>
 *   <button type="button">Accept</button>
 * </FocusScope>
 * ```
 */
export const FocusScope: Component<FocusScopeProps> = (props) => {
	let element: HTMLDivElement | undefined;
	createFocusTrap(
		() => element,
		() => props.trapped === true
	);
	const rest = omit(props, 'children', 'ref', 'trapped');

	return (
		<div
			ref={(node) => {
				element = node;
				applyRef(props.ref, node);
			}}
			tabindex={props.trapped ? -1 : undefined}
			{...rest}
		>
			{props.children}
		</div>
	);
};
