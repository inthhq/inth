'use client';

import type { SurfaceControl } from '@inth/sdk/ui/utils/envelope-surface';
import { forwardRef as createForwardRef } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';

import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { Slot } from '~/components/shared/libs/slot';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSource } from '~/context/session-surface-context';

import { useControl } from './hooks';
import { boundContent, refuseOverride } from './parts';

export interface ControlProps extends Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	'role' | 'aria-checked' | 'aria-pressed'
> {
	/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
	control: string;
	/** Render the child element instead of a button, keeping the binding and press. */
	asChild?: boolean;
	/** Recorded as the act's source. Defaults to `custom-ui`. */
	source?: SessionSource;
}

/** `props` without an accessible name a locked control's label would lose to. */
const withoutName = function withoutName(
	entry: SurfaceControl | undefined,
	props: Record<string, unknown>
): Record<string, unknown> {
	if (
		!(entry?.locked && ('aria-label' in props || 'aria-labelledby' in props))
	) {
		return props;
	}
	refuseOverride(entry, 'accessible name');
	return Object.fromEntries(
		Object.entries(props).filter(
			([key]) => key !== 'aria-label' && key !== 'aria-labelledby'
		)
	);
};

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
	'objection-switch',
]);

/**
 * Level 2 (impl/sdk.md §4.4): binds any element to an envelope control.
 * It carries `data-inth-control`, joins the render check and presses the
 * control through the session on click, so a custom part cannot bypass
 * confirmations, signal locks or locked labels. Its role and state come
 * from the control's kind: a switch is a `switch` whose `aria-checked`
 * follows the session and the stock draft. A locked control renders the
 * pack's text; `children` and `aria-label` cannot replace it.
 *
 * @example
 * ```tsx
 * <Control control="reject-all" className="my-button">Reject</Control>
 * ```
 */
export const Control = createForwardRef<HTMLButtonElement, ControlProps>(
	(
		{ control, asChild, source = 'custom-ui', onClick, children, ...props },
		ref
	) => {
		const surface = useSessionSurface();
		const bound = useControl(control);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			bound?.ref
		);
		const entry = bound?.control;
		const isSwitch = entry !== undefined && SWITCH_KINDS.has(entry.kind);
		const domProps = withoutName(entry, props);
		const content = boundContent(surface, entry, children, asChild);
		const Comp = asChild ? Slot : 'button';
		const disabled = entry?.disabled === true || props.disabled;
		return (
			<Comp
				type={asChild ? undefined : 'button'}
				{...domProps}
				role={isSwitch ? 'switch' : undefined}
				aria-checked={isSwitch ? bound?.checked === true : undefined}
				disabled={disabled}
				ref={composedRef}
				data-inth-control={control}
				onClick={(event: MouseEvent<HTMLButtonElement>) => {
					onClick?.(event);
					if (!event.defaultPrevented) {
						bound?.press({ source });
					}
				}}
			>
				{content}
			</Comp>
		);
	}
);

Control.displayName = 'Control';
