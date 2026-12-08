import { toggleAccordionValue } from '@inth/sdk/ui/primitives/accordion';
import type { AccordionType } from '@inth/sdk/ui/primitives/accordion';
import styles from '@inth/sdk/ui/styles/components/accordion';
import type {
	AccordionSize,
	AccordionVariant,
} from '@inth/sdk/ui/styles/primitives';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useTheme } from '../../hooks/use-theme';
import { createControllable } from '../controllable';
import { AccordionContext } from './accordion-context';
import type { AccordionContextValue } from './accordion-context';

/** Props for {@link AccordionRoot}. */
export interface AccordionRootProps extends JSX.HTMLAttributes<HTMLDivElement> {
	/** `single` keeps one item open; `multiple` lets several stay open. */
	type: AccordionType;
	/** Lets the open item of a `single` accordion close again. */
	collapsible?: boolean;
	/** The open item, or items for `multiple`, when the caller holds the state. */
	value?: string | string[];
	/** The item or items open at first when the accordion holds the state. */
	defaultValue?: string | string[];
	/** Called with the open item or items after a trigger is pressed. */
	onValueChange?: (value: string | string[]) => void;
	/**
	 * Drop the stock classes from the root and every part inside it. The
	 * provider's `noStyle` does the same.
	 */
	noStyle?: boolean;
	/** Written to `data-size`. Defaults to `medium`. */
	size?: AccordionSize;
	/** Written to `data-variant`. Defaults to `default`. */
	variant?: AccordionVariant;
}

/**
 * The accordion's container. It holds which items are open and shares that
 * with the items inside it.
 *
 * @example
 * ```tsx
 * <Accordion.Root type="single" collapsible>
 *   <Accordion.Item value="analytics">
 *     <Accordion.Trigger>Analytics</Accordion.Trigger>
 *     <Accordion.Content>Measures how the site is used.</Accordion.Content>
 *   </Accordion.Item>
 * </Accordion.Root>
 * ```
 */
export const AccordionRoot: Component<AccordionRootProps> = (props) => {
	const theme = useTheme();
	const noStyle = () => theme().noStyle || props.noStyle;
	const [value, setValue] = createControllable<string | string[] | undefined>({
		defaultValue: () =>
			props.defaultValue ?? (props.type === 'multiple' ? [] : undefined),
		onChange: (next) => {
			if (next !== undefined) {
				props.onValueChange?.(next);
			}
		},
		value: () => props.value,
	});
	const context: AccordionContextValue = {
		noStyle,
		toggle: (itemValue) => {
			setValue(
				toggleAccordionValue({
					collapsible: props.collapsible,
					itemValue,
					type: props.type,
					value: value(),
				})
			);
		},
		type: () => props.type,
		value,
	};
	const rest = omit(
		props,
		'children',
		'class',
		'collapsible',
		'defaultValue',
		'noStyle',
		'onValueChange',
		'size',
		'type',
		'value',
		'variant'
	);

	return (
		<AccordionContext value={context}>
			<div
				class={[!noStyle() && styles.list, props.class]}
				data-size={noStyle() ? undefined : (props.size ?? 'medium')}
				data-slot="accordion-root"
				data-variant={noStyle() ? undefined : (props.variant ?? 'default')}
				{...rest}
			>
				{props.children}
			</div>
		</AccordionContext>
	);
};
