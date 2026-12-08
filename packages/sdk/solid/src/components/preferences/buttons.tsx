/** The widget's footer buttons. Each takes the policy's label by default. */
import { children, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentLabels } from '../../component-hooks/use-consent-labels';
import { ChoiceButton } from '../parts/choice-button';
import type { ChoiceButtonProps } from '../parts/choice-button';

/** Props for a footer button of the widget. */
export type ConsentWidgetButtonProps = Omit<
	ChoiceButtonProps,
	'action' | 'slotKey'
>;

/**
 * Saves the choices staged in the widget's switches. It takes the
 * `components.button.primary` part.
 */
export const ConsentWidgetSaveButton: Component<ConsentWidgetButtonProps> = (
	props
) => {
	const labels = useConsentLabels();
	const own = children(() => props.children);
	const rest = omit(props, 'children');

	return (
		<ChoiceButton
			action="custom-consent"
			consentAction="save"
			closeConsentDialog
			{...rest}
			slotKey="button.primary"
			data-testid="consent-widget-footer-save-button"
		>
			{own() ?? labels().actions.save}
		</ChoiceButton>
	);
};

/**
 * Refuses every optional category. It takes the
 * `components.button.secondary` part.
 */
export const ConsentWidgetRejectButton: Component<ConsentWidgetButtonProps> = (
	props
) => {
	const labels = useConsentLabels();
	const own = children(() => props.children);
	const rest = omit(props, 'children');

	return (
		<ChoiceButton
			size="small"
			action="reject-consent"
			consentAction="reject"
			{...rest}
			slotKey="button.secondary"
			data-testid="consent-widget-reject-button"
			closeConsentBanner
			closeConsentDialog
		>
			{own() ?? labels().actions.reject}
		</ChoiceButton>
	);
};

/**
 * Allows every category. It takes the `components.button.secondary` part.
 */
export const ConsentWidgetAcceptAllButton: Component<
	ConsentWidgetButtonProps
> = (props) => {
	const labels = useConsentLabels();
	const own = children(() => props.children);
	const rest = omit(props, 'children');

	return (
		<ChoiceButton
			size="small"
			action="accept-consent"
			consentAction="accept"
			{...rest}
			slotKey="button.secondary"
			data-testid="consent-widget-footer-accept-all-button"
			closeConsentBanner
			closeConsentDialog
		>
			{own() ?? labels().actions.accept}
		</ChoiceButton>
	);
};

/**
 * Opens the preference dialog. It takes the `components.button.secondary`
 * part.
 */
export const ConsentWidgetCustomizeButton: Component<
	ConsentWidgetButtonProps
> = (props) => {
	const labels = useConsentLabels();
	const own = children(() => props.children);
	const rest = omit(props, 'children');

	return (
		<ChoiceButton
			action="open-consent-dialog"
			consentAction="customize"
			{...rest}
			slotKey="button.secondary"
			data-testid="consent-widget-footer-customize-button"
		>
			{own() ?? labels().actions.customize}
		</ChoiceButton>
	);
};
