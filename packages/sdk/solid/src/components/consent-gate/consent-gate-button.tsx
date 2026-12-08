import type { AllConsentNames } from '@inth/sdk/engine';
import { children, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentGateCopy } from '../../component-hooks/use-consent-gate';
import { useSlotProps } from '../../hooks/use-slot-props';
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
 * The button of the consent gate's placeholder. A press opens the consent
 * dialog, where the visitor can allow the category. Its default text is
 * the translated label for `category`. It takes the
 * `components.consent-gate.button` part over `components.button.primary`.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentGateButton: Component<ConsentGateButtonProps> = (props) => {
	const copy = useConsentGateCopy(() => props.category);
	// The gate's part goes on top of `button.primary`, which the button
	// applies itself. The button's own class and style win over both.
	const slot = useSlotProps(
		() => 'consent-gate.button',
		() => ({ class: props.class, style: props.style })
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'style');

	return (
		<ChoiceButton
			mode="stroke"
			size="small"
			variant="primary"
			{...slot()}
			{...rest}
			action="open-consent-dialog"
			data-testid="consent-gate-button"
		>
			{own() ?? copy().actionLabel}
		</ChoiceButton>
	);
};
