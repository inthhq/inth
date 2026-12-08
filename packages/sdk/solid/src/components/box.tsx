import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../hooks/use-slot-props';
import { useTheme } from '../hooks/use-theme';

/** Props for {@link Box}. */
export interface BoxProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** The `components` part whose attributes the element takes. */
	slotKey?: ConsentComponentSlotKey;
	/** The stock class, dropped under `noStyle`. */
	baseClass?: JSX.ClassValue;
	/** Drop the stock class. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * A `div` that takes its classes and attributes from the `components` part
 * named by `slotKey`, merged with its own props.
 *
 * @example
 * ```tsx
 * <Box slotKey="banner.footer" baseClass={styles.footer}>…</Box>
 * ```
 */
export const Box: Component<BoxProps> = (props) => {
	const theme = useTheme();
	const slot = useSlotProps(
		() => props.slotKey,
		() => ({
			baseClass: props.baseClass,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'baseClass',
		'children',
		'class',
		'noStyle',
		'slotKey',
		'style'
	);

	return (
		<div
			{...slot()}
			{...rest}
		>
			{props.children}
		</div>
	);
};
