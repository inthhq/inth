'use client';

/**
 * A footer button of the Privacy Choices prompt or dialog under a
 * contract-2 session. Kept separate from `privacy-choices-parts.tsx` so
 * first-layer banners do not pull in `CategoryGroupView`, `RightsRowView`,
 * `envelopePanel`, or `panel.css` before options open.
 */

import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import { forwardRef as createForwardRef, useMemo } from 'react';
import type { Ref } from 'react';

import { useComposedRefs } from '~/components/shared/libs/compose-refs';
import { ConsentButton } from '~/components/shared/primitives/consent-button';
import { useSessionSurface } from '~/context/session-surface-context';
import type { SessionActionButtonProps } from '~/context/session-surface-context';

import { ControlLabel, withoutName } from './parts';

/**
 * The control a footer action presses: the envelope's, or once the first
 * layer is answered, the controller's own settings Reject all and Accept
 * all (`reject-all`, `accept-all`), which its bind marks all the same.
 * Save commits the draft; it is no control of its own.
 */
const pressedControl = (
	id: string | undefined,
	envelopeControl: string | undefined
): string | undefined =>
	envelopeControl ?? (id === SAVE_CONTROL ? undefined : id);

/**
 * A footer button of the Privacy Choices prompt or dialog under a
 * contract-2 session. It carries the envelope control its action presses
 * (`data-inth-control`) and joins the render check. Its text is the
 * pack's, always (§5).
 */
export const SessionActionButton = createForwardRef<
	HTMLButtonElement,
	SessionActionButtonProps
>(
	(
		{
			action,
			layer,
			isPrimary,
			look,
			onClick,
			onWarm,
			earlyTap,
			disabled,
			slotKey,
			baseClassName,
			...props
		},
		ref
	) => {
		const surface = useSessionSurface();
		const actions = layer === 'first' ? surface?.first : surface?.settings;
		const id = actions?.controls[action];
		const view =
			layer === 'first' ? surface?.banner?.view.envelope : surface?.envelope;
		const control = view?.controls.find((c) => c.id === id);
		const bindRef = surface?.bindRef;
		const controlId = pressedControl(id, control?.id);
		const controlRef = useMemo(
			() => (controlId ? bindRef?.(controlId) : undefined),
			[bindRef, controlId]
		);
		const composedRef = useComposedRefs(
			ref as Ref<HTMLButtonElement>,
			controlRef
		);
		// Every word is the pack's: the control's label, or Save's
		// (`control.save`), which is no envelope control of its own.
		const content =
			surface && control ? (
				<ControlLabel
					surface={surface}
					control={control}
				/>
			) : (
				(surface?.labels[action] ?? '')
			);
		return (
			<ConsentButton
				ref={composedRef}
				action="custom-consent"
				performDefaultAction={false}
				consentAction={action}
				earlyTap={earlyTap ?? layer === 'first'}
				isPrimary={isPrimary}
				slotKey={slotKey}
				{...(baseClassName ? { baseClassName } : undefined)}
				{...(disabled === undefined ? undefined : { disabled })}
				{...look}
				data-inth-control={controlId}
				onClick={onClick}
				onWarm={onWarm}
				{...withoutName(surface, control, props)}
			>
				{content}
			</ConsentButton>
		);
	}
);

SessionActionButton.displayName = 'SessionActionButton';
