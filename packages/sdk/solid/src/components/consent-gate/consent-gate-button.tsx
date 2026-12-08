import type { AllConsentNames } from '@inth/sdk/engine';
import { children, omit } from 'solid-js';
import type { Component } from 'solid-js';

import {
	useConsentGateCopy,
	useGrantConsentGateCategory,
} from '../../component-hooks/use-consent-gate';
import { useSlotProps } from '../../hooks/use-slot-props';
import { callHandler } from '../../primitives/dom-props';
import { ChoiceButton } from '../parts/choice-button';
import type { ChoiceButtonProps } from '../parts/choice-button';

/** Props for {@link ConsentGateButton}. */
export interface ConsentGateButtonProps extends Omit<
	ChoiceButtonProps,
	'action' | 'slotKey'
> {
	/** The category the gate needs; it fills the default label. */
	category: AllConsentNames;
}

/**
 * The button of the consent gate's placeholder. A press records an explicit
 * grant of `category` alone; every other category keeps its current value.
 * When the policy can't take that grant on its own (an IAB TCF policy, or a
 * category it doesn't offer or has locked), a press opens the consent
 * dialog instead. Its default text is
 * the translated label for `category`. It takes the
 * `components.consent-gate.button` part over `components.button.primary`.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentGateButton: Component<ConsentGateButtonProps> = (props) => {
	const copy = useConsentGateCopy(() => props.category);
	const grant = useGrantConsentGateCategory(() => props.category);
	// The gate's part goes on top of `button.primary`, which the button
	// applies itself. The button's own class and style win over both.
	const slot = useSlotProps(
		() => 'consent-gate.button',
		() => ({ class: props.class, style: props.style })
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'onClick', 'style');

	return (
		<ChoiceButton
			mode="stroke"
			size="small"
			variant="primary"
			{...slot()}
			{...rest}
			action="set-consent"
			performDefaultAction={false}
			// The slot's handler and the button's own both run; either can
			// call `preventDefault()` to stop the grant.
			onClick={(event) => {
				callHandler(slot().onClick as ConsentGateButtonProps['onClick'], event);
				callHandler(props.onClick, event);
				if (!event.defaultPrevented) {
					grant();
				}
			}}
			data-testid="consent-gate-button"
		>
			{own() ?? copy().actionLabel}
		</ChoiceButton>
	);
};
