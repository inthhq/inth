import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import { PREFERENCE_ITEM_SLOTS } from '@inth/sdk/ui/primitives/preference-item';
import styles from '@inth/sdk/ui/styles/components/preference-item';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { usePreferenceItemContext } from './preference-item-context';

/** Props for {@link PreferenceItemTitle}. */
export interface PreferenceItemTitleProps extends JSX.HTMLAttributes<HTMLHeadingElement> {
	/** Drop the stock class from this title. Defaults to the root's `noStyle`. */
	noStyle?: boolean;
	/** The `components` part whose attributes the title takes. */
	slotKey?: ConsentComponentSlotKey;
}

/** The item's name, as an `h3`. */
export const PreferenceItemTitle: Component<PreferenceItemTitleProps> = (
	props
) => {
	const root = usePreferenceItemContext();
	const theme = useTheme();
	const slot = useSlotProps(
		() => props.slotKey,
		() => ({
			baseClass: styles.title,
			class: props.class,
			noStyle: props.noStyle ?? root.noStyle() ?? theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(props, 'children', 'class', 'noStyle', 'slotKey', 'style');

	return (
		<h3
			{...slot()}
			{...rest}
			data-slot={PREFERENCE_ITEM_SLOTS.title}
		>
			{props.children}
		</h3>
	);
};
