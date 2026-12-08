import { getOpenState } from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/accordion';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { ariaBoolean } from '../dom-props';
import {
	useAccordionContext,
	useAccordionItemContext,
} from './accordion-context';

/** Props for {@link AccordionContent}. */
export interface AccordionContentProps extends JSX.HTMLAttributes<HTMLElement> {
	/** A class for the innermost element, which holds the children. */
	innerClass?: JSX.ClassValue;
	/** Drop the stock classes from this content. */
	noStyle?: boolean;
}

/**
 * What an item shows while open. It stays in the DOM while closed, with
 * `aria-hidden` and `data-state="closed"`, so the stylesheet can animate
 * the height.
 */
export const AccordionContent: Component<AccordionContentProps> = (props) => {
	const accordion = useAccordionContext();
	const item = useAccordionItemContext();
	const noStyle = () => accordion.noStyle() || props.noStyle;
	const rest = omit(props, 'children', 'class', 'innerClass', 'noStyle');

	return (
		<section
			aria-hidden={ariaBoolean(!item.open())}
			aria-labelledby={item.triggerId}
			class={[!noStyle() && styles.content, props.class]}
			data-slot="accordion-content"
			data-state={getOpenState(item.open())}
			id={item.contentId}
			{...rest}
		>
			<div
				class={noStyle() ? undefined : styles.contentViewport}
				data-slot="accordion-content-viewport"
			>
				<div class={[!noStyle() && styles.contentInner, props.innerClass]}>
					{props.children}
				</div>
			</div>
		</section>
	);
};
