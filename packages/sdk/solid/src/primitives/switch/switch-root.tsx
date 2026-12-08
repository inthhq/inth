import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import {
	getSwitchState,
	toggleSwitchValue,
} from '@inth/sdk/ui/primitives/switch';
import styles from '@inth/sdk/ui/styles/components/switch';
import type { SwitchSize } from '@inth/sdk/ui/styles/primitives';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { createControllable } from '../controllable';
import { ariaBoolean, callHandler } from '../dom-props';

/** Props for {@link SwitchRoot}. */
export interface SwitchRootProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'disabled' | 'onChange' | 'role' | 'type'
> {
	/** Stops the switch from changing and removes it from the Tab order. */
	disabled?: boolean;
	/** Whether the switch is on, when the caller holds the state. */
	checked?: boolean;
	/** Whether the switch is on at first. Defaults to `false`. */
	defaultChecked?: boolean;
	/** Called with the next state after a click or Enter. */
	onCheckedChange?: (checked: boolean) => void;
	/**
	 * Drop the stock classes from the switch, its track and its thumb.
	 * Defaults to the provider's `noStyle`.
	 */
	noStyle?: boolean;
	/** Written to `data-size`. Defaults to `medium`. */
	size?: SwitchSize;
}

/**
 * An on/off switch: a `role="switch"` button holding a track and a thumb.
 * `data-state` is `checked` or `unchecked`. A click, Space or Enter flips
 * it, unless it is disabled. Under an `InthProvider` its three elements
 * take the `components.switch` parts `root`, `track` and `thumb`.
 *
 * @example
 * ```tsx
 * <Switch.Root
 *   aria-label="Analytics"
 *   checked={analytics()}
 *   onCheckedChange={setAnalytics}
 * />
 * ```
 */
export const SwitchRoot: Component<SwitchRootProps> = (props) => {
	const [checked, setChecked] = createControllable({
		defaultValue: () => props.defaultChecked ?? false,
		onChange: (next) => props.onCheckedChange?.(next),
		value: () => props.checked,
	});
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const rootSlot = useSlotProps(
		() => 'switch.root',
		() => ({
			baseClass: styles.root,
			class: props.class,
			noStyle: noStyle(),
			style: props.style,
		})
	);
	const trackSlot = useSlotProps(
		() => 'switch.track',
		() => ({ baseClass: styles.track, noStyle: noStyle() })
	);
	const thumbSlot = useSlotProps(
		() => 'switch.thumb',
		() => ({ baseClass: styles.thumb, noStyle: noStyle() })
	);
	const toggle = (): void => {
		if (!props.disabled) {
			setChecked(toggleSwitchValue(checked()));
		}
	};
	const rest = omit(
		props,
		'checked',
		'class',
		'defaultChecked',
		'disabled',
		'noStyle',
		'onCheckedChange',
		'onClick',
		'onKeyDown',
		'size',
		'style'
	);

	return (
		<button
			{...rootSlot()}
			{...rest}
			aria-checked={ariaBoolean(checked())}
			data-disabled={getDataDisabled(props.disabled)}
			data-size={noStyle() ? undefined : (props.size ?? 'medium')}
			data-slot="switch"
			data-state={getSwitchState(checked())}
			disabled={props.disabled}
			onClick={(event) => {
				toggle();
				callHandler(props.onClick, event);
			}}
			onKeyDown={(event) => {
				// Enter toggles here and its click is cancelled, so one press
				// toggles once. Space still arrives as a click.
				if (event.key === 'Enter') {
					event.preventDefault();
					toggle();
				}
				callHandler(props.onKeyDown, event);
			}}
			role="switch"
			type="button"
		>
			<span
				{...trackSlot()}
				data-slot="switch-track"
			>
				<span
					{...thumbSlot()}
					data-slot="switch-thumb"
				/>
			</span>
		</button>
	);
};
