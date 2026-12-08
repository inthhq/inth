import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';
import type { Component } from 'solid-js';

import { useOptOutConfirmationOpen } from '../../hooks/use-opt-out-confirmation';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import type { SlotStyleInput } from '../../utils/merge-slot-props';

/** Props for {@link OptOutConfirmationOverlay}. */
export interface OptOutConfirmationOverlayProps {
	/** A class for the backdrop. */
	class?: JSX.ClassValue;
	/** Inline styles for the backdrop. */
	style?: SlotStyleInput;
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
	/** Whether the confirmation is open. Defaults to its own state. */
	open?: boolean;
}

/**
 * The backdrop behind the opt-out confirmation. It fades in on the frame
 * after it opens. It takes the `opt-out-confirmation.overlay` part.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationOverlay: Component<
	OptOutConfirmationOverlayProps
> = (props) => {
	const confirmationOpen = useOptOutConfirmationOpen();
	const theme = useTheme();
	const open = () => props.open ?? confirmationOpen();
	const noStyle = () => Boolean(theme().noStyle || props.noStyle);
	const [isVisible, setIsVisible] = createSignal(false);

	createEffect(
		() => ({
			disableAnimation: theme().disableAnimation === true,
			shown: open(),
		}),
		({ disableAnimation, shown }) => {
			if (shown || disableAnimation) {
				const frame = requestAnimationFrame(() => setIsVisible(shown));
				return () => cancelAnimationFrame(frame);
			}
			const duration = Number.parseInt(
				getComputedStyle(document.documentElement).getPropertyValue(
					'--opt-out-confirmation-animation-duration'
				) || '200',
				10
			);
			const timer = setTimeout(() => setIsVisible(false), duration);
			return () => clearTimeout(timer);
		}
	);

	const animates = () => !(noStyle() || theme().disableAnimation);
	const slot = useSlotProps(
		() => 'opt-out-confirmation.overlay',
		() => ({
			baseClass: styles.overlay,
			class: [
				props.class,
				{
					[styles.overlayVisible ?? '']: animates() && isVisible(),
					[styles.overlayHidden ?? '']: animates() && !isVisible(),
				},
			],
			noStyle: noStyle(),
			style: props.style,
		})
	);

	return (
		<div
			{...slot()}
			aria-hidden="true"
			data-disable-animation={theme().disableAnimation ? '' : undefined}
			data-state={open() ? 'open' : 'closed'}
			data-testid="opt-out-confirmation-overlay"
			role="presentation"
		/>
	);
};
