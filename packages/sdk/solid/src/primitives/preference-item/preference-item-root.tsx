import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import {
	getPreferenceItemState,
	PREFERENCE_ITEM_SLOTS,
} from '@inth/sdk/ui/primitives/preference-item';
import styles from '@inth/sdk/ui/styles/components/preference-item';
import type { JSX } from '@solidjs/web';
import { createUniqueId, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { createControllable } from '../controllable';
import { PreferenceItemContext } from './preference-item-context';
import type { PreferenceItemContextValue } from './preference-item-context';

/** Props for {@link PreferenceItemRoot}. */
export interface PreferenceItemRootProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Whether the details show, when the caller holds the state. */
	open?: boolean;
	/** Whether the details show at first. Defaults to `false`. */
	defaultOpen?: boolean;
	/** Called with the next state after the trigger is pressed. */
	onOpenChange?: (open: boolean) => void;
	/** Stops the trigger from opening or closing the details. */
	disabled?: boolean;
	/**
	 * Drop the stock classes from the root and every part inside it.
	 * Defaults to the provider's `noStyle`.
	 */
	noStyle?: boolean;
	/** The `components` part whose attributes the root takes. */
	slotKey?: ConsentComponentSlotKey;
}

/**
 * One row of a preference list: a header with a trigger and a control, and
 * details the trigger shows and hides. The root holds the open state and
 * carries it as `data-state`.
 *
 * @example
 * ```tsx
 * <PreferenceItem.Root>
 *   <PreferenceItem.Trigger>
 *     <PreferenceItem.Header>
 *       <PreferenceItem.Title>Analytics</PreferenceItem.Title>
 *     </PreferenceItem.Header>
 *   </PreferenceItem.Trigger>
 *   <PreferenceItem.Control>
 *     <Switch.Root aria-label="Analytics" />
 *   </PreferenceItem.Control>
 *   <PreferenceItem.Content>Measures how the site is used.</PreferenceItem.Content>
 * </PreferenceItem.Root>
 * ```
 */
export const PreferenceItemRoot: Component<PreferenceItemRootProps> = (
	props
) => {
	const id = createUniqueId();
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const slot = useSlotProps(
		() => props.slotKey,
		() => ({
			baseClass: styles.root,
			class: props.class,
			noStyle: noStyle(),
			style: props.style,
		})
	);
	const [open, setOpen] = createControllable({
		defaultValue: () => props.defaultOpen ?? false,
		onChange: (next) => props.onOpenChange?.(next),
		value: () => props.open,
	});
	const context: PreferenceItemContextValue = {
		contentId: `inth-preference-item-content-${id}`,
		disabled: () => props.disabled,
		noStyle,
		open,
		setOpen,
		triggerId: `inth-preference-item-trigger-${id}`,
	};
	const rest = omit(
		props,
		'children',
		'class',
		'defaultOpen',
		'disabled',
		'noStyle',
		'onOpenChange',
		'open',
		'slotKey',
		'style'
	);

	return (
		<PreferenceItemContext value={context}>
			<div
				{...slot()}
				{...rest}
				data-disabled={getDataDisabled(props.disabled)}
				data-slot={PREFERENCE_ITEM_SLOTS.root}
				data-state={getPreferenceItemState(open())}
			>
				{props.children}
			</div>
		</PreferenceItemContext>
	);
};
