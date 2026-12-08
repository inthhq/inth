import styles from '@inth/sdk/ui/styles/components/button';
import type {
	ButtonMode,
	ButtonSize,
	ButtonVariant,
} from '@inth/sdk/ui/styles/primitives';
import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

/** Props for {@link ButtonRoot}. */
export interface ButtonRootProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	/** Written to `data-variant`. Defaults to `primary`. */
	variant?: ButtonVariant;
	/** Written to `data-mode`. Defaults to `filled`. */
	mode?: ButtonMode;
	/** Written to `data-size`. Defaults to `medium`. */
	size?: ButtonSize;
	/** Drop the stock class and the `data-*` attributes it styles from. */
	noStyle?: boolean;
}

/**
 * The stock button. The stylesheet reads its look from `data-variant`,
 * `data-mode` and `data-size`. Its `type` defaults to `button`.
 *
 * @example
 * ```tsx
 * <Button.Root variant="neutral" mode="stroke" onClick={save}>
 *   Save
 * </Button.Root>
 * ```
 */
export const ButtonRoot: Component<ButtonRootProps> = (props) => {
	const rest = omit(
		props,
		'children',
		'class',
		'mode',
		'noStyle',
		'size',
		'type',
		'variant'
	);

	return (
		<button
			class={[!props.noStyle && styles.button, props.class]}
			data-mode={props.noStyle ? undefined : (props.mode ?? 'filled')}
			data-size={props.noStyle ? undefined : (props.size ?? 'medium')}
			data-variant={props.noStyle ? undefined : (props.variant ?? 'primary')}
			// oxlint-disable-next-line react/button-has-type -- `type` is always set: the caller's, or `button`.
			type={props.type ?? 'button'}
			{...rest}
		>
			{props.children}
		</button>
	);
};
