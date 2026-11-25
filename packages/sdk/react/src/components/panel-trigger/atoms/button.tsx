'use client';

import styles from '@inth/sdk/ui/styles/components/consent-dialog-trigger';
import { forwardRef as createForwardRef, useMemo } from 'react';
import type { FocusEvent, MouseEvent, PointerEvent, ReactNode } from 'react';

import { useIdleDialogWarming, warmDialogChunk } from '~/chunk-warming';
import { useTriggerLabels } from '~/component-hooks/use-trigger-labels';
import {
	composeRefs,
	useComposedRefs,
} from '~/components/shared/libs/compose-refs';
import { useSessionSurface } from '~/context/session-surface-context';
import { usePolicyRule } from '~/hooks';
import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/ui-config-context';
import { mergeSlotProps } from '~/utils/merge-slot-props';

import type { CornerPosition, TriggerSize } from '../types';
import { useTriggerContext } from './root';

const cornerClassMap = {
	'bottom-left': styles.bottomLeft,
	'bottom-right': styles.bottomRight,
	'top-left': styles.topLeft,
	'top-right': styles.topRight,
} as const satisfies Record<CornerPosition, string | undefined>;

const sizeClassMap = {
	lg: styles.lg,
	md: styles.md,
	sm: styles.sm,
} as const;

export interface TriggerButtonProps {
	children: ReactNode;

	/**
	 * Size of the trigger button.
	 * @default 'md'
	 */
	size?: TriggerSize;

	/**
	 * Accessible label for the button. Defaults to the `trigger.label`
	 * translation ("Open privacy settings").
	 */
	ariaLabel?: string;

	className?: string;

	/**
	 * When true, removes default styling.
	 * @default false
	 */
	noStyle?: boolean;

	'data-testid'?: string;
}

/**
 * The clickable button element for the trigger.
 *
 * @example
 * ```tsx
 * <ConsentDialogTrigger.Button>
 *   <ConsentDialogTrigger.Icon />
 *   <span>Privacy Settings</span>
 * </ConsentDialogTrigger.Button>
 * ```
 */
export const TriggerButton = createForwardRef<
	HTMLButtonElement,
	TriggerButtonProps
>(
	(
		{
			children,
			size = 'md',
			ariaLabel,
			className,
			'data-testid': dataTestId = 'consent-dialog-trigger',
			noStyle,
		},
		ref
	) => {
		const policy = usePolicyRule();
		const triggerLabels = useTriggerLabels();
		// Contract 2: the trigger is the envelope's persistent settings link.
		const session = useSessionSurface();
		const settings = session?.links?.settings;
		const linkRef = useMemo(
			() =>
				session && settings
					? composeRefs(
							session.bind(settings.id),
							session.deliver('settings-link', session.deliveries.settingsLink)
						)
					: undefined,
			[session, settings]
		);
		const composedRef = useComposedRefs(ref, linkRef);
		const { components } = useUIConfig();
		const { disableAnimation, noStyle: contextNoStyle } = useTheme();
		const {
			corner,
			isDragging,
			isSnapping,
			endsDrag,
			handlers,
			dragStyle,
			openDialog,
		} = useTriggerContext();

		// The trigger only opens the dialog, so it preloads it like every other
		// dialog opener: in idle time while mounted, and on hover or focus.
		useIdleDialogWarming(true);

		const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
			if (endsDrag(event)) {
				return;
			}
			openDialog();
		};

		const finalNoStyle = noStyle ?? contextNoStyle;
		const buttonStyle = mergeSlotProps(components?.trigger?.root, {
			baseClassName: [
				styles.trigger,
				cornerClassMap[corner],
				sizeClassMap[size],
				isDragging && styles.dragging,
				isSnapping && styles.snapping,
			],
			className,
			'data-testid': dataTestId,
			noStyle: finalNoStyle,
			style: dragStyle,
			...handlers,
		});

		// These replace the `trigger.root` slot's handlers in `buttonStyle`, so
		// they call them before warming the dialog chunk.
		const handleFocus = (event: FocusEvent<HTMLButtonElement>) => {
			buttonStyle.onFocus?.(event);
			warmDialogChunk();
		};
		const handlePointerEnter = (event: PointerEvent<HTMLButtonElement>) => {
			buttonStyle.onPointerEnter?.(event);
			warmDialogChunk();
		};

		return (
			<button
				{...buttonStyle}
				ref={composedRef}
				type="button"
				data-inth-control={settings?.id}
				data-inth-trigger="true"
				data-inth-rights={policy.rights.join(' ')}
				// Stops the hover and snap transitions, as on the other surfaces.
				data-disable-animation={disableAnimation ? '' : undefined}
				aria-label={
					settings
						? session?.text.label(settings)
						: (ariaLabel ?? triggerLabels.label)
				}
				onClick={handleClick}
				onFocus={handleFocus}
				onPointerEnter={handlePointerEnter}
			>
				{children}
			</button>
		);
	}
);

TriggerButton.displayName = 'ConsentDialogTrigger.Button';
