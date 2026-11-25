'use client';

import { forwardRef as createForwardRef } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';

import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { Slot } from '~/components/shared/libs/slot';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionSource } from '~/context/session-surface-context';

export interface ControlProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	/** The envelope control id, such as `accept-all` or `purpose:marketing`. */
	control: string;
	/** Render the child element instead of a button, keeping the binding and press. */
	asChild?: boolean;
	/** Recorded as the act's source. Defaults to `custom-ui`. */
	source?: SessionSource;
}

/**
 * Level 2 (impl/sdk.md §4.4): binds any element to an envelope control.
 * It carries `data-inth-control`, joins the render check and presses the
 * control through the session on click, so a custom part cannot bypass
 * confirmations, signal locks or locked labels. A switch gets its
 * `role` and `aria-checked` from the control's value.
 *
 * @example
 * ```tsx
 * <Control control="reject-all" className="my-button">Reject</Control>
 * ```
 */
export const Control = createForwardRef<HTMLButtonElement, ControlProps>(
	({ control, asChild, source = 'custom-ui', onClick, ...props }, ref) => {
		const surface = useSessionSurface();
		const entry = surface?.envelope?.controls.find((c) => c.id === control);
		const isSwitch = entry?.value !== undefined;
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			surface?.bind(control)
		);
		const Comp = asChild ? Slot : 'button';
		return (
			<Comp
				type={asChild ? undefined : 'button'}
				role={isSwitch ? 'switch' : undefined}
				aria-checked={isSwitch ? entry?.value === true : undefined}
				{...props}
				ref={composedRef}
				data-inth-control={control}
				onClick={(event: MouseEvent<HTMLButtonElement>) => {
					onClick?.(event);
					if (!event.defaultPrevented) {
						surface?.press(control, { source });
					}
				}}
			/>
		);
	}
);

Control.displayName = 'Control';
