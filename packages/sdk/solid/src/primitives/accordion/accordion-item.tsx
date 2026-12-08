import { isAccordionItemOpen } from '@inth/sdk/ui/primitives/accordion';
import {
	getDataDisabled,
	getOpenState,
} from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/accordion';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { AccordionItemContext, useAccordionContext } from './accordion-context';
import type { AccordionItemContextValue } from './accordion-context';

/** Props for {@link AccordionItem}. */
export interface AccordionItemProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** Names the item in the root's `value`. */
	value: string;
	/** Stops the item's trigger from opening or closing it. */
	disabled?: boolean;
	/** Drop the stock class from this item. */
	noStyle?: boolean;
}

/**
 * One section of an accordion: a trigger and the content it shows. Its
 * `data-state` is `open` or `closed`.
 */
export const AccordionItem: Component<AccordionItemProps> = (props) => {
	const accordion = useAccordionContext();
	const id = createUniqueId();
	const open = createMemo(() =>
		isAccordionItemOpen(accordion.type(), accordion.value(), props.value)
	);
	const context: AccordionItemContextValue = {
		contentId: `inth-accordion-content-${id}`,
		disabled: () => props.disabled,
		open,
		triggerId: `inth-accordion-trigger-${id}`,
		value: () => props.value,
	};
	const rest = omit(props, 'children', 'class', 'disabled', 'noStyle', 'value');

	return (
		<AccordionItemContext value={context}>
			<div
				class={[
					!(accordion.noStyle() || props.noStyle) && styles.item,
					props.class,
				]}
				data-disabled={getDataDisabled(props.disabled)}
				data-slot="accordion-item"
				data-state={getOpenState(open())}
				{...rest}
			>
				{props.children}
			</div>
		</AccordionItemContext>
	);
};
