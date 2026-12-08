import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import {
	getPreferenceItemState,
	PREFERENCE_ITEM_SLOTS,
	togglePreferenceItemValue,
} from '@inth/sdk/ui/primitives/preference-item';
import styles from '@inth/sdk/ui/styles/components/preference-item';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { ariaBoolean, callHandler } from '../dom-props';
import { usePreferenceItemContext } from './preference-item-context';

/** Props for {@link PreferenceItemTrigger}. */
export interface PreferenceItemTriggerProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'type'
> {
	/** Drop the stock class from this trigger. Defaults to the root's `noStyle`. */
	noStyle?: boolean;
	/** The `components` part whose attributes the trigger takes. */
	slotKey?: ConsentComponentSlotKey;
}

/** The button that shows and hides the item's details. */
export const PreferenceItemTrigger: Component<PreferenceItemTriggerProps> = (
	props
) => {
	const root = usePreferenceItemContext();
	const theme = useTheme();
	const slot = useSlotProps(
		() => props.slotKey,
		() => ({
			baseClass: styles.trigger,
			class: props.class,
			noStyle: props.noStyle ?? root.noStyle() ?? theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'children',
		'class',
		'noStyle',
		'onClick',
		'slotKey',
		'style'
	);

	return (
		<button
			{...slot()}
			{...rest}
			aria-controls={root.contentId}
			aria-disabled={root.disabled() ? 'true' : undefined}
			aria-expanded={ariaBoolean(root.open())}
			data-disabled={getDataDisabled(root.disabled())}
			data-slot={PREFERENCE_ITEM_SLOTS.trigger}
			data-state={getPreferenceItemState(root.open())}
			disabled={root.disabled()}
			id={root.triggerId}
			onClick={(event) => {
				if (!root.disabled()) {
					root.setOpen(togglePreferenceItemValue(root.open()));
				}
				callHandler(props.onClick, event);
			}}
			type="button"
		>
			{props.children}
		</button>
	);
};
