import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { PreferenceItemSlot } from '@inth/sdk/ui/primitives/preference-item';
import styles from '@inth/sdk/ui/styles/components/preference-item';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { usePreferenceItemContext } from './preference-item-context';

/** Props for the layout parts of a preference item. */
export interface PreferenceItemSlotProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Drop the stock class from this part. Defaults to the root's `noStyle`. */
	noStyle?: boolean;
	/** The `components` part whose attributes this part takes. */
	slotKey?: ConsentComponentSlotKey;
}

/**
 * Builds one layout part of a preference item: a `div` with the part's
 * stock class and `data-slot`.
 *
 * @param slot - The part's `data-slot` value.
 * @param classKey - The part's entry in the preference item class map.
 * @internal
 */
export const createPreferenceItemSlot = function createPreferenceItemSlot(
	slot: PreferenceItemSlot,
	classKey: 'auxiliary' | 'control' | 'header' | 'leading' | 'meta'
): Component<PreferenceItemSlotProps> {
	return function PreferenceItemSlotPart(props) {
		const root = usePreferenceItemContext();
		const theme = useTheme();
		const part = useSlotProps(
			() => props.slotKey,
			() => ({
				baseClass: styles[classKey],
				class: props.class,
				noStyle: props.noStyle ?? root.noStyle() ?? theme().noStyle,
				style: props.style,
			})
		);
		const rest = omit(props, 'class', 'noStyle', 'slotKey', 'style');

		return (
			<div
				{...part()}
				{...rest}
				data-slot={slot}
			/>
		);
	};
};
