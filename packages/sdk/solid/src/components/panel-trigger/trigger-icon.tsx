import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import type { JSX } from '@solidjs/web';
import { children, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { ConsentTriggerIcon } from '../trigger-icon';
import type { TriggerIcon as TriggerIconType } from './panel-trigger.model';
import { useTriggerContext } from './trigger-context';

type BuiltInIcon = 'privacy-choices' | 'branding' | 'fingerprint' | 'settings';

/**
 * The trigger's glyph: a built-in icon by name, or the caller's element.
 * Any other text draws the choicemark, as an unknown name does.
 *
 * @internal
 */
export const TriggerGlyph: Component<{ icon?: TriggerIconType }> = (props) => {
	const trigger = useTriggerContext();
	// Resolved once: reading `props.icon` again would build the element again.
	const icon = children(() => props.icon);
	const builtIn = (): BuiltInIcon | undefined => {
		const value = icon();
		if (value === 'branding') {
			return 'branding';
		}
		if (value === 'fingerprint') {
			return 'fingerprint';
		}
		if (value === 'settings') {
			return 'settings';
		}
		return value === undefined || value === null || typeof value !== 'object'
			? 'privacy-choices'
			: undefined;
	};

	return (
		<Show
			when={builtIn()}
			fallback={icon()}
		>
			{(name) => (
				<ConsentTriggerIcon
					icon={name()}
					branding={trigger.branding()}
				/>
			)}
		</Show>
	);
};

/** Props for {@link TriggerIcon}. */
export interface TriggerIconProps {
	/**
	 * The icon to draw: `'privacy-choices'` for the choicemark
	 * (https://choicemark.org), `'branding'` for the c15t or Inth mark,
	 * `'fingerprint'`, `'settings'`, or a custom element.
	 *
	 * @defaultValue 'privacy-choices'
	 */
	icon?: TriggerIconType;
	/** A class for the icon's wrapper. */
	class?: JSX.ClassValue;
	/**
	 * Drop the stock class.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
}

/**
 * The trigger's icon. It is decorative; the button carries the accessible
 * name.
 *
 * @example
 * ```tsx
 * <ConsentBannerTrigger.Icon icon="fingerprint" />
 * ```
 */
export const TriggerIcon: Component<TriggerIconProps> = (props) => {
	const theme = useTheme();
	const slot = useSlotProps(
		() => 'trigger.icon',
		() => ({
			baseClass: styles.icon,
			class: props.class,
			noStyle: props.noStyle ?? theme().noStyle,
		})
	);

	return (
		<span
			{...slot()}
			aria-hidden="true"
		>
			<TriggerGlyph icon={props.icon} />
		</span>
	);
};
