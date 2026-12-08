import type { AllConsentNames } from '@inth/sdk/engine';
import styles from '@inth/sdk/ui/styles/components/consent-gate';
import { children, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentGateCopy } from '../../component-hooks/use-consent-gate';
import { Box } from '../box';
import type { BoxProps } from '../box';

/** Props for {@link ConsentGateTitle}. */
export interface ConsentGateTitleProps extends Omit<BoxProps, 'slotKey'> {
	/** The category whose translated title is the default text. */
	category?: AllConsentNames;
}

/**
 * The text of the consent gate's placeholder: its children, or the
 * translated title for `category`. It takes the
 * `components.consent-gate.title` part.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentGateTitle: Component<ConsentGateTitleProps> = (props) => {
	const copy = useConsentGateCopy(() => props.category ?? 'necessary');
	const own = children(() => props.children);
	const rest = omit(props, 'category', 'children');

	return (
		<Box
			baseClass={styles.title}
			data-testid="consent-gate-title"
			slotKey="consent-gate.title"
			{...rest}
		>
			{own() ?? (props.category ? copy().title : undefined)}
		</Box>
	);
};
