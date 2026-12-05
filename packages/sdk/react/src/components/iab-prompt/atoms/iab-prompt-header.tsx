'use client';

import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import { forwardRef as createForwardRef } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';

import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';
import { mergeSlotProps } from '~/utils/merge-slot-props';

interface IABConsentBannerHeaderProps extends HTMLAttributes<HTMLDivElement> {
	children: ReactNode;
	'data-testid'?: string;
}

/**
 * Header component for the IAB Consent Banner.
 *
 * @remarks
 * Container for title, description, purpose list, and legitimate interest notice.
 *
 * @public
 */
const IABConsentBannerHeader = createForwardRef<
	HTMLDivElement,
	IABConsentBannerHeaderProps
>(({ children, className, 'data-testid': dataTestId, ...props }, ref) => {
	const { components } = useUIConfig();
	const { noStyle } = useTheme();
	const themedStyle = mergeSlotProps(components?.['iab-banner']?.header, {
		baseClassName: [surfaceStyles.head, cardStyles.head],
		className,
		'data-testid': dataTestId ?? 'iab-consent-banner-header',
		noStyle,
		...props,
	});

	return (
		<div
			ref={ref}
			{...themedStyle}
		>
			{children}
		</div>
	);
});

IABConsentBannerHeader.displayName = 'IABConsentBannerHeader';

export { IABConsentBannerHeader };
