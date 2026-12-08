import actionStyles from '@inth/sdk/ui/styles/components/consent-actions';
import styles from '@inth/sdk/ui/styles/components/consent-widget';
import { omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { Box } from '../box';
import type { BoxProps } from '../box';

/**
 * The widget's footer, which holds its action groups. It takes the
 * `components.manager.footer` part, and `components.manager.actions` over
 * it.
 */
export const ConsentWidgetFooter: Component<Omit<BoxProps, 'slotKey'>> = (
	props
) => {
	const theme = useTheme();
	// The caller's class is the actions part's stock class: `noStyle` drops
	// it with the footer's own.
	const actions = useSlotProps(
		() => 'manager.actions',
		() => ({
			baseClass: props.class,
			noStyle: theme().noStyle,
			style: props.style,
		})
	);
	const rest = omit(props, 'class', 'style');

	return (
		<Box
			baseClass={styles.footer}
			data-testid="consent-widget-footer"
			{...rest}
			{...actions()}
			slotKey="manager.footer"
		/>
	);
};

/**
 * One group of footer actions. It takes the
 * `components.manager.actionGroup` part.
 */
export const ConsentWidgetFooterSubGroup: Component<BoxProps> = (props) => (
	<Box
		baseClass={actionStyles.actionGroup}
		data-testid="consent-widget-footer-sub-group"
		{...props}
		slotKey="manager.actionGroup"
	/>
);
