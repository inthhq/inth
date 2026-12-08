import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';

/** Props for {@link TriggerText}. */
export interface TriggerTextProps {
	children?: JSX.Element;
	/** A class for the label. */
	class?: JSX.ClassValue;
	/**
	 * Drop the stock class.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
}

/**
 * A text label inside the trigger button.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Button>
 *   <ConsentBannerTrigger.Icon />
 *   <ConsentBannerTrigger.Text>Privacy Settings</ConsentBannerTrigger.Text>
 * </ConsentBannerTrigger.Button>
 * ```
 */
export const TriggerText: Component<TriggerTextProps> = (props) => {
	const theme = useTheme();
	const slot = useSlotProps(
		() => 'trigger.text',
		() => ({
			baseClass: styles.text,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
		})
	);

	return <span {...slot()}>{props.children}</span>;
};
