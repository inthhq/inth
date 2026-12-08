import {
	getCollapsibleState,
	toggleCollapsibleValue,
} from '@inth/sdk/ui/primitives/collapsible';
import { getDataDisabled } from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/collapsible';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean, callHandler } from '../dom-props';
import { useCollapsibleContext } from './collapsible-context';

/** Props for {@link CollapsibleTrigger}. */
export interface CollapsibleTriggerProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'type'
> {
	/** Drop the stock class from this trigger. */
	noStyle?: boolean;
}

/** The button that shows and hides the collapsible's content. */
export const CollapsibleTrigger: Component<CollapsibleTriggerProps> = (
	props
) => {
	const root = useCollapsibleContext();
	const rest = omit(props, 'children', 'class', 'noStyle', 'onClick');

	return (
		<button
			aria-controls={root.contentId}
			aria-disabled={root.disabled() ? 'true' : undefined}
			aria-expanded={ariaBoolean(root.open())}
			class={[
				!(root.noStyle() || props.noStyle) && styles.trigger,
				props.class,
			]}
			data-disabled={getDataDisabled(root.disabled())}
			data-slot="collapsible-trigger"
			data-state={getCollapsibleState(root.open())}
			disabled={root.disabled()}
			id={root.triggerId}
			onClick={(event) => {
				if (!root.disabled()) {
					root.setOpen(toggleCollapsibleValue(root.open()));
				}
				callHandler(props.onClick, event);
			}}
			type="button"
			{...rest}
		>
			{props.children}
		</button>
	);
};
