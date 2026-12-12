import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';

import { useComponentConfig } from '../../hooks/use-component-config';
import {
	OptOutConfirmationDoneButton,
	OptOutConfirmationPreferencesLink,
} from './buttons';
import {
	OptOutConfirmationCard,
	OptOutConfirmationDescription,
	OptOutConfirmationDetails,
	OptOutConfirmationFooter,
	OptOutConfirmationHeader,
	OptOutConfirmationStatus,
	OptOutConfirmationTitle,
} from './parts';
import { OptOutConfirmationRoot } from './root';

/** Props for `OptOutConfirmation`. */
export interface OptOutConfirmationProps {
	/** Whether it shows. Defaults to the opt-out confirmation state. */
	open?: boolean;
	/** Called when Done, Escape or the preferences link requests a close. */
	onClose?: () => void;
	/** Turn the entrance animation off. */
	disableAnimation?: boolean;
	/** Drop the stock classes. */
	noStyle?: boolean;
	/** Lock page scroll while open. Defaults to `true`. */
	scrollLock?: boolean;
	/** Keep Tab focus inside while open. Defaults to `true`. */
	trapFocus?: boolean;
	/** A custom backdrop element, or `false` for none. */
	overlay?: JSX.Element | false;
	/**
	 * Marks a confirmation another surface embeds.
	 *
	 * @internal
	 */
	embedded?: boolean;
}

/**
 * The confirmation a one-step opt-out shows: that the opt-out is honored,
 * what it covers, its receipt, a Done button and a link to the full
 * preference center.
 */
export const OptOutConfirmationView: Component<OptOutConfirmationProps> = (
	props
) => {
	const config = useComponentConfig(() => ({
		disableAnimation: props.disableAnimation,
		noStyle: props.noStyle,
	}));

	return (
		<OptOutConfirmationRoot
			open={props.open}
			onClose={() => props.onClose?.()}
			disableAnimation={config().disableAnimation}
			noStyle={config().noStyle}
			scrollLock={props.scrollLock}
			trapFocus={props.trapFocus}
			overlay={props.overlay}
			embedded={props.embedded}
		>
			<OptOutConfirmationCard>
				<OptOutConfirmationHeader>
					<OptOutConfirmationTitle />
				</OptOutConfirmationHeader>
				<OptOutConfirmationStatus />
				<OptOutConfirmationDescription />
				<OptOutConfirmationDetails />
				<OptOutConfirmationFooter>
					<OptOutConfirmationDoneButton />
					<OptOutConfirmationPreferencesLink />
				</OptOutConfirmationFooter>
			</OptOutConfirmationCard>
		</OptOutConfirmationRoot>
	);
};
