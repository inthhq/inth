'use client';

import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import type { ReactNode } from 'react';

import { useTheme } from '~/hooks/use-theme';
import { useUIConfig } from '~/use-ui-config';
import { mergeSlotProps } from '~/utils/merge-slot-props';

export interface TriggerTextProps {
	children: ReactNode;

	className?: string;

	/**
	 * When true, removes default styling.
	 * @default false
	 */
	noStyle?: boolean;
}

/**
 * Text component for adding labels to the trigger button.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Button>
 *   <ConsentBannerTrigger.Icon />
 *   <ConsentBannerTrigger.Text>Privacy Settings</ConsentBannerTrigger.Text>
 * </ConsentBannerTrigger.Button>
 * ```
 */
export const TriggerText = ({
	children,
	className,
	noStyle,
}: TriggerTextProps): ReactNode => {
	const { components } = useUIConfig();
	const { noStyle: contextNoStyle } = useTheme();
	const textProps = mergeSlotProps(components?.trigger?.text, {
		baseClassName: styles.text,
		className,
		noStyle: noStyle ?? contextNoStyle,
	});

	return <span {...textProps}>{children}</span>;
};

TriggerText.displayName = 'ConsentBannerTrigger.Text';
