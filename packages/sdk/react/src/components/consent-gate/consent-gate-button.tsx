import type { AllConsentNames } from '@inth/sdk/engine';
import { forwardRef as createForwardRef, useCallback } from 'react';
import type { MouseEvent } from 'react';

import {
	useConsentGateCopy,
	useGrantConsentGateCategory,
} from '~/component-hooks/use-consent-gate';
import { useUIConfig } from '~/use-ui-config';
import { getSlotProps, mergeSlotProps } from '~/utils/merge-slot-props';

import { ConsentButton } from '../shared/primitives/consent-button';
import type { ConsentButtonProps } from '../shared/primitives/consent-button.model';

const ConsentGateButton = createForwardRef<
	HTMLButtonElement,
	Omit<ConsentButtonProps, 'slotKey'> & { category: AllConsentNames }
>(({ children, category, className, onClick, style, ...props }, ref) => {
	const { actionLabel: defaultText } = useConsentGateCopy(category);
	const grant = useGrantConsentGateCategory(category);
	const { components } = useUIConfig();
	// The gate's slot goes on top of `button.primary`, which the button
	// applies itself. The button's own class and style win over both.
	const { onClick: slotOnClick, ...slotProps } = mergeSlotProps(
		getSlotProps(components, 'consent-gate.button'),
		{ className, style }
	);
	// The slot's handler and the button's own both run; either can call
	// `preventDefault()` to stop the grant.
	const handleClick = useCallback(
		(event: MouseEvent<HTMLButtonElement>) => {
			slotOnClick?.(event);
			onClick?.(event);
			if (!event.defaultPrevented) {
				grant();
			}
		},
		[grant, onClick, slotOnClick]
	);

	return (
		<ConsentButton
			mode="stroke"
			size="small"
			variant="primary"
			{...slotProps}
			{...props}
			ref={ref}
			// The gate grants its category itself, and opens the dialog only
			// when the policy can't take that grant on its own.
			action="set-consent"
			performDefaultAction={false}
			onClick={handleClick}
			category={category}
			data-testid="consent-gate-button"
		>
			{children ?? defaultText}
		</ConsentButton>
	);
});

ConsentGateButton.displayName = 'ConsentGateButton';

export { ConsentGateButton };
