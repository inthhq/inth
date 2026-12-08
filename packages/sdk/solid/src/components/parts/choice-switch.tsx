import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { ariaBoolean } from '../../primitives/dom-props';

/** Props for {@link ChoiceSwitch}. */
export interface ChoiceSwitchProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'onChange' | 'role' | 'type'
> {
	/** Whether the switch is on. */
	checked: boolean;
	/** Called with the next state when the switch is pressed. */
	onCheckedChange: (checked: boolean) => void;
	/** The vendor table's switches are smaller. */
	size?: 'default' | 'small';
	/** Drop the stock class. */
	noStyle?: boolean;
}

/**
 * A Privacy Choices switch: a `role="switch"` button the row names with
 * `aria-labelledby` and describes with `aria-describedby`. It is never
 * `disabled` for a vendor; a category that cannot change shows "Always on"
 * instead of a switch. It takes the `components.switch.root` part, as the
 * `ConsentWidget` switch does.
 *
 * @internal
 */
export const ChoiceSwitch: Component<ChoiceSwitchProps> = (props) => {
	const slot = useSlotProps(
		() => 'switch.root',
		() => ({
			baseClass: styles.switch,
			class: props.class,
			noStyle: props.noStyle,
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'checked',
		'class',
		'noStyle',
		'onCheckedChange',
		'size',
		'style'
	);

	return (
		// A switch, not a checkbox: it applies or stages at once, and screen
		// readers announce on and off.
		<button
			{...rest}
			{...slot()}
			type="button"
			role="switch"
			aria-checked={ariaBoolean(props.checked)}
			data-size={props.size === 'small' ? 'small' : undefined}
			data-state={props.checked ? 'checked' : 'unchecked'}
			onClick={() => props.onCheckedChange(!props.checked)}
		/>
	);
};
