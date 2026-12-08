import { isOptOutTrigger } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import type { Accessor, Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useTriggerLabels } from '../../component-hooks/use-trigger-labels';
import {
	useResolvedPresentation,
	useSessionSurface,
	useSnapshot,
} from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { applyRef } from '../../primitives/dom-props';
import type { TriggerSize } from './panel-trigger.model';
import { useTriggerContext } from './trigger-context';

/** The stock class of each corner. */
export const CORNER_CLASSES = {
	'bottom-left': styles.bottomLeft,
	'bottom-right': styles.bottomRight,
	'top-left': styles.topLeft,
	'top-right': styles.topRight,
} as const satisfies Record<CornerPosition, string | undefined>;

/** The stock class of each size. */
export const SIZE_CLASSES = {
	lg: styles.lg,
	md: styles.md,
	sm: styles.sm,
} as const satisfies Record<TriggerSize, string | undefined>;

/**
 * The trigger button's accessible name: the `trigger.label` translation,
 * or under a session the policy's. Without a session, a rule that carries
 * the opt-out right names it after the opt-out link.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useTriggerButtonLabel =
	function useTriggerButtonLabel(): Accessor<string> {
		const labels = useTriggerLabels();
		const surface = useSessionSurface();
		const snapshot = useSnapshot();
		const translations = useTranslations();
		const presentation = useResolvedPresentation();
		return createMemo(() =>
			surface() === null && isOptOutTrigger(snapshot())
				? resolveOptOutLink(translations(), presentation()?.optOutLink).label
				: labels().label
		);
	};

/** Props for {@link TriggerButton}. */
export interface TriggerButtonProps {
	children?: JSX.Element;
	/**
	 * The size of the button.
	 *
	 * @defaultValue 'md'
	 */
	size?: TriggerSize;
	/** A class for the button. */
	class?: JSX.ClassValue;
	/**
	 * Drop the stock classes.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
	/** The button's test id. Defaults to `consent-dialog-trigger`. */
	'data-testid'?: string;
	/** Receives the button element. */
	ref?: JSX.Ref<HTMLButtonElement>;
}

/**
 * The trigger's button. A press opens the preference dialog; a drag moves
 * the trigger to another corner.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Button>
 *   <ConsentBannerTrigger.Icon />
 *   <span>Privacy Settings</span>
 * </ConsentBannerTrigger.Button>
 * ```
 */
export const TriggerButton: Component<TriggerButtonProps> = (props) => {
	const label = useTriggerButtonLabel();
	const theme = useTheme();
	const trigger = useTriggerContext();
	const slot = useSlotProps(
		() => 'trigger.root',
		() => ({
			baseClass: [
				styles.trigger,
				CORNER_CLASSES[trigger.corner()],
				SIZE_CLASSES[props.size ?? 'md'],
				{
					[styles.dragging ?? '']: trigger.isDragging(),
					[styles.snapping ?? '']: trigger.isSnapping(),
				},
			],
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
			style: trigger.dragStyle(),
		})
	);

	return (
		<button
			data-testid={props['data-testid'] ?? 'consent-dialog-trigger'}
			onPointerCancel={(event) => trigger.handlers.onPointerCancel(event)}
			onPointerDown={(event) => trigger.handlers.onPointerDown(event)}
			onPointerMove={(event) => trigger.handlers.onPointerMove(event)}
			onPointerUp={(event) => trigger.handlers.onPointerUp(event)}
			{...slot()}
			ref={(node) => applyRef(props.ref, node)}
			type="button"
			data-inth-trigger="true"
			// Stops the hover and snap transitions, as on the other surfaces.
			data-disable-animation={theme().disableAnimation ? '' : undefined}
			aria-label={label()}
			onClick={(event) => {
				if (!trigger.endsDrag(event)) {
					trigger.openDialog();
				}
			}}
		>
			{props.children}
		</button>
	);
};
