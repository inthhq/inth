import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import type { ButtonMode } from '@inth/sdk/ui/styles/primitives';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, omit, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { ChoiceButton } from '../components/parts/choice-button';
import { useSessionSurface } from '../hooks';
import { applyRef } from '../primitives/dom-props';
import { useSessionRefs } from './element-refs';
import { ControlLabel, useLockedControl } from './parts';

/** Props for {@link SessionActionButton}. */
export interface SessionActionButtonProps extends Omit<
	JSX.ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'onClick'
> {
	/** The footer action the button shows. */
	action: SurfaceAction;
	/** The footer the action comes from: the banner's first layer or settings. */
	layer: 'first' | 'settings';
	/** Whether this is the primary action of its footer. */
	isPrimary: boolean;
	/** One variant and mode for every action of an equal-weight group. */
	look?: { mode?: ButtonMode; variant?: 'primary' | 'neutral' } | undefined;
	/** Runs the action. The surface passes its own handler. */
	onClick: () => void;
	/** Loads what the action opens on intent (hover, focus). */
	onWarm?: () => void;
	/** Whether a tap before hydration replays. Default: the first layer's actions. */
	earlyTap?: boolean;
	/** The `components` part whose attributes the button takes. */
	slotKey?: ConsentComponentSlotKey;
	/** A class the surface adds beside the stock button class. */
	baseClass?: JSX.ClassValue;
}

/**
 * A footer button of the consent prompt or dialog under a session. It
 * carries the envelope control its action presses (`data-inth-control`)
 * and joins the render check. Its text is always the pack's: the control's
 * label, or Save's, which is no envelope control of its own.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <SessionActionButton
 *   action="accept"
 *   layer="first"
 *   isPrimary
 *   data-testid="consent-banner-accept-button"
 *   onClick={() => surface()?.banner?.actions.act('accept', surface()!.host)}
 * />
 * ```
 */
export const SessionActionButton: Component<SessionActionButtonProps> = (
	props
) => {
	const surface = useSessionSurface();
	const refs = useSessionRefs();
	const id = createMemo(() => {
		const current = surface();
		return (props.layer === 'first' ? current?.first : current?.settings)
			?.controls[props.action];
	});
	const control = createMemo(() => {
		const current = surface();
		const view =
			props.layer === 'first'
				? current?.banner?.view.envelope
				: current?.envelope;
		const controlId = id();
		return view?.controls.find((candidate) => candidate.id === controlId);
	});
	// The control a footer action presses: the envelope's, or once the
	// first layer is answered, the controller's own settings Reject all and
	// Accept all, which its bind marks all the same. Save commits the draft.
	const controlId = createMemo(() => {
		const own = id();
		return control()?.id ?? (own === SAVE_CONTROL ? undefined : own);
	});
	const name = useLockedControl(surface, control, props);
	const bindControl = refs.bind(controlId);
	const rest = omit(
		props,
		'action',
		'aria-label',
		'aria-labelledby',
		'baseClass',
		'earlyTap',
		'isPrimary',
		'layer',
		'look',
		'onClick',
		'onWarm',
		'ref',
		'slotKey'
	);

	return (
		<ChoiceButton
			action="custom-consent"
			performDefaultAction={false}
			consentAction={props.action}
			earlyTap={props.earlyTap ?? props.layer === 'first'}
			isPrimary={props.isPrimary}
			slotKey={props.slotKey}
			baseClass={props.baseClass}
			mode={props.look?.mode}
			variant={props.look?.variant}
			data-inth-control={controlId()}
			onClick={() => props.onClick()}
			onWarm={() => props.onWarm?.()}
			{...rest}
			aria-label={name.label()}
			aria-labelledby={name.labelledBy()}
			ref={(node: HTMLButtonElement) => {
				bindControl(node);
				applyRef(props.ref, node);
			}}
		>
			<Show
				when={control()}
				fallback={surface()?.labels[props.action] ?? ''}
			>
				{(entry) => (
					<Show when={surface()}>
						{(current) => (
							<ControlLabel
								surface={current()}
								control={entry()}
							/>
						)}
					</Show>
				)}
			</Show>
		</ChoiceButton>
	);
};
