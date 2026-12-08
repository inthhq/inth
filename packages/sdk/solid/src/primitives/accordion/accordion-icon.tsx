import styles from '@inth/sdk/ui/styles/components/accordion';
import { Dynamic } from '@solidjs/web';
import type { JSX, ValidComponent } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link AccordionIcon}. */
export interface AccordionIconProps extends JSX.HTMLAttributes<HTMLElement> {
	/** The tag or component to render. Defaults to `div`. */
	as?: ValidComponent;
	/** Drop the stock class from this icon. */
	noStyle?: boolean;
}

/** The slot beside a trigger's label, for an icon or a control. */
export const AccordionIcon: Component<AccordionIconProps> = (props) => {
	const rest = omit(props, 'as', 'class', 'noStyle');

	return (
		<Dynamic
			component={props.as ?? 'div'}
			class={[!props.noStyle && styles.control, props.class]}
			data-slot="accordion-icon"
			{...rest}
		/>
	);
};
