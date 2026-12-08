import {
	getDataDisabled,
	getOpenState,
} from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/accordion';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean, callHandler } from '../dom-props';
import {
	useAccordionContext,
	useAccordionItemContext,
} from './accordion-context';

/** Props for {@link AccordionTrigger}. */
export interface AccordionTriggerProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'type'
> {
	/** Drop the stock class from this trigger. */
	noStyle?: boolean;
}

/**
 * The button that opens and closes its item. It names the content through
 * `aria-controls` and reports the state through `aria-expanded`.
 */
export const AccordionTrigger: Component<AccordionTriggerProps> = (props) => {
	const accordion = useAccordionContext();
	const item = useAccordionItemContext();
	const rest = omit(props, 'children', 'class', 'noStyle', 'onClick');

	return (
		<button
			aria-controls={item.contentId}
			aria-disabled={item.disabled() ? 'true' : undefined}
			aria-expanded={ariaBoolean(item.open())}
			class={[
				!(accordion.noStyle() || props.noStyle) && styles.triggerRow,
				props.class,
			]}
			data-disabled={getDataDisabled(item.disabled())}
			data-slot="accordion-trigger"
			data-state={getOpenState(item.open())}
			disabled={item.disabled()}
			id={item.triggerId}
			onClick={(event) => {
				accordion.toggle(item.value());
				callHandler(props.onClick, event);
			}}
			type="button"
			{...rest}
		>
			{props.children}
		</button>
	);
};
