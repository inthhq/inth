import { getOpenState } from '@inth/sdk/ui/primitives/data-state';
import styles from '@inth/sdk/ui/styles/components/accordion';
import { Dynamic } from '@solidjs/web';
import type { JSX } from '@solidjs/web';
import { children, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useAccordionItemContext } from './accordion-context';

/** An icon component and the class it takes, for {@link AccordionArrow}. */
export interface AccordionArrowIcon {
	Element: Component<JSX.SvgSVGAttributes<SVGSVGElement>>;
	class?: string;
}

/** Props for {@link AccordionArrow}. */
export interface AccordionArrowProps extends JSX.HTMLAttributes<HTMLSpanElement> {
	/** Replaces the stock plus icon. `openIcon` wins when both are set. */
	closeIcon?: AccordionArrowIcon;
	/** Replaces the stock plus icon. */
	openIcon?: AccordionArrowIcon;
	/** Drop the stock class from this arrow. */
	noStyle?: boolean;
}

/** The stock plus icon. The stylesheet turns it while the item is open. */
const DefaultArrowIcon: Component<JSX.SvgSVGAttributes<SVGSVGElement>> = (
	props
) => (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-linecap="round"
		stroke-linejoin="round"
		stroke-width={2}
		{...props}
	>
		<title>Open</title>
		<path d="M5 12h14M12 5v14" />
	</svg>
);

/**
 * The open and close indicator of an item. It renders its children, or a
 * plus icon when it has none, and carries the item's `data-state`.
 */
export const AccordionArrow: Component<AccordionArrowProps> = (props) => {
	const item = useAccordionItemContext();
	const own = children(() => props.children);
	const icon = () => props.openIcon ?? props.closeIcon;
	const rest = omit(
		props,
		'children',
		'class',
		'closeIcon',
		'noStyle',
		'openIcon'
	);

	return (
		<span
			class={[!props.noStyle && styles.arrow, props.class]}
			data-slot="accordion-arrow"
			data-state={getOpenState(item.open())}
			{...rest}
		>
			<Show
				when={own() === undefined || own() === null}
				fallback={own()}
			>
				<Dynamic
					component={icon()?.Element ?? DefaultArrowIcon}
					aria-hidden="true"
					class={icon()?.class}
					data-slot="accordion-arrow-icon"
				/>
			</Show>
		</span>
	);
};
