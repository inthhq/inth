import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link AccordionHeader}. */
export type AccordionHeaderProps = JSX.HTMLAttributes<HTMLDivElement>;

/** An unstyled `div` around an item's trigger. */
export const AccordionHeader: Component<AccordionHeaderProps> = (props) => {
	const rest = omit(props, 'children');

	return (
		<div
			data-slot="accordion-header"
			{...rest}
		>
			{props.children}
		</div>
	);
};
