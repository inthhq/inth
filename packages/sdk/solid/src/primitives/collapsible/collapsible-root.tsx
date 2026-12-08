import { getCollapsibleState } from '@inth/sdk/ui/primitives/collapsible';
import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/collapsible';
import type { JSX } from '@solidjs/web';
import { createUniqueId, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useTheme } from '../../hooks/use-theme';
import { createControllable } from '../controllable';
import { CollapsibleContext } from './collapsible-context';
import type { CollapsibleContextValue } from './collapsible-context';

/** Props for {@link CollapsibleRoot}. */
export interface CollapsibleRootProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Whether the content shows, when the caller holds the state. */
	open?: boolean;
	/** Whether the content shows at first. Defaults to `false`. */
	defaultOpen?: boolean;
	/** Called with the next state after the trigger is pressed. */
	onOpenChange?: (open: boolean) => void;
	/** Stops the trigger from opening or closing the content. */
	disabled?: boolean;
	/**
	 * Drop the stock classes from the root and its trigger. The provider's
	 * `noStyle` does the same.
	 */
	noStyle?: boolean;
}

/**
 * A region one trigger shows and hides. The root holds the open state and
 * carries it as `data-state`.
 *
 * @example
 * ```tsx
 * <Collapsible.Root>
 *   <Collapsible.Trigger>Details</Collapsible.Trigger>
 *   <Collapsible.Content>Stored for 30 days.</Collapsible.Content>
 * </Collapsible.Root>
 * ```
 */
export const CollapsibleRoot: Component<CollapsibleRootProps> = (props) => {
	const id = createUniqueId();
	const theme = useTheme();
	const noStyle = () => theme().noStyle || props.noStyle;
	const [open, setOpen] = createControllable({
		defaultValue: () => props.defaultOpen ?? false,
		onChange: (next) => props.onOpenChange?.(next),
		value: () => props.open,
	});
	const context: CollapsibleContextValue = {
		contentId: `inth-collapsible-content-${id}`,
		disabled: () => props.disabled,
		noStyle,
		open,
		setOpen,
		triggerId: `inth-collapsible-trigger-${id}`,
	};
	const rest = omit(
		props,
		'children',
		'class',
		'defaultOpen',
		'disabled',
		'noStyle',
		'onOpenChange',
		'open'
	);

	return (
		<CollapsibleContext value={context}>
			<div
				class={[!noStyle() && styles.root, props.class]}
				data-disabled={getDataDisabled(props.disabled)}
				data-slot="collapsible-root"
				data-state={getCollapsibleState(open())}
				{...rest}
			>
				{props.children}
			</div>
		</CollapsibleContext>
	);
};
