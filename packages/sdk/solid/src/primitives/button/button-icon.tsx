import styles from '@inth/sdk/ui/styles/components/button';
import { Dynamic } from '@solidjs/web';
import type { JSX, ValidComponent } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link ButtonIcon}. */
export interface ButtonIconProps extends JSX.HTMLAttributes<HTMLElement> {
	/** The tag or component to render. Defaults to `div`. */
	as?: ValidComponent;
}

/**
 * An icon inside a `Button.Root`, sized and spaced by the button's
 * stylesheet.
 *
 * @example
 * ```tsx
 * <Button.Root>
 *   <Button.Icon as={CheckIcon} />
 *   Accept
 * </Button.Root>
 * ```
 */
export const ButtonIcon: Component<ButtonIconProps> = (props) => {
	const rest = omit(props, 'as', 'class');

	return (
		<Dynamic
			component={props.as ?? 'div'}
			class={[styles.buttonIcon, props.class]}
			{...rest}
		/>
	);
};
