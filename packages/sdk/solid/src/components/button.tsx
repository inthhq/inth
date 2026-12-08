import styles from '@inth/sdk/ui/styles/components/button';
import type {
	ButtonMode,
	ButtonSize,
	ButtonVariant,
} from '@inth/sdk/ui/styles/primitives';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../hooks/use-slot-props';
import { useTheme } from '../hooks/use-theme';

/** Props for {@link ConsentButton}. */
export interface ConsentButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	/** Written to `data-variant`. Defaults to `primary`. */
	variant?: ButtonVariant;
	/** Written to `data-mode`. Defaults to `filled`. */
	mode?: ButtonMode;
	/** Written to `data-size`. Defaults to `small`. */
	size?: ButtonSize;
	/**
	 * Drop the stock button class and the `data-*` attributes it styles
	 * from. Defaults to the provider's `noStyle`.
	 */
	noStyle?: boolean;
}

/**
 * The stock button, for a custom consent UI. It takes the
 * `components.button.primary` part when its variant is `primary` and
 * `components.button.secondary` otherwise. It records nothing itself; pass
 * `onClick`.
 *
 * @example
 * ```tsx
 * <ConsentButton variant="neutral" mode="stroke" onClick={reject}>
 *   Reject
 * </ConsentButton>
 * ```
 */
export const ConsentButton: Component<ConsentButtonProps> = (props) => {
	const theme = useTheme();
	const noStyle = () => props.noStyle ?? theme().noStyle;
	const variant = () => props.variant ?? 'primary';
	const slot = useSlotProps(
		() => (variant() === 'primary' ? 'button.primary' : 'button.secondary'),
		() => ({
			baseClass: styles.button,
			class: props.class,
			noStyle: noStyle(),
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'children',
		'class',
		'mode',
		'noStyle',
		'size',
		'style',
		'type',
		'variant'
	);

	return (
		<button
			data-mode={noStyle() ? undefined : (props.mode ?? 'filled')}
			data-size={noStyle() ? undefined : (props.size ?? 'small')}
			data-variant={noStyle() ? undefined : variant()}
			// oxlint-disable-next-line react/button-has-type -- `type` is always set: the caller's, or `button`.
			type={props.type ?? 'button'}
			{...slot()}
			{...rest}
		>
			{props.children}
		</button>
	);
};
