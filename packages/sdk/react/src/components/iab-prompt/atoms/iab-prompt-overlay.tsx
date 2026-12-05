'use client';

import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import { forwardRef as createForwardRef } from 'react';
import type { HTMLAttributes } from 'react';

import { useActiveUI } from '~/hooks';
import { useLateEntry } from '~/hooks/use-late-entry';
import { useScrollLock } from '~/hooks/use-scroll-lock';
import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';
import { mergeSlotProps } from '~/utils/merge-slot-props';

interface OverlayProps extends HTMLAttributes<HTMLDivElement> {
	noStyle?: boolean;
}

const IABConsentBannerOverlay = createForwardRef<HTMLDivElement, OverlayProps>(
	({ className, style, noStyle, ...props }, ref) => {
		const activeUI = useActiveUI();
		const {
			disableAnimation,
			noStyle: contextNoStyle,
			scrollLock,
		} = useTheme();
		const { components } = useUIConfig();

		// The root component filters by model.
		const shouldShow = activeUI === 'banner';

		const theme = mergeSlotProps(components?.['iab-banner']?.overlay, {
			baseClassName: surfaceStyles.scrim,
			className,
			noStyle: contextNoStyle || noStyle,
			style,
			...props,
		});

		useScrollLock(!!(shouldShow && scrollLock));
		const lateEntry =
			useLateEntry(!!(shouldShow && scrollLock)) && !disableAnimation;

		if (!shouldShow || !scrollLock) {
			return null;
		}

		return (
			<div
				ref={ref}
				{...theme}
				aria-hidden="true"
				data-animation={disableAnimation ? 'off' : undefined}
				data-entry={lateEntry ? 'late' : 'immediate'}
				data-testid="iab-consent-banner-overlay"
			/>
		);
	}
);

IABConsentBannerOverlay.displayName = 'IABConsentBannerOverlay';

export { IABConsentBannerOverlay };
