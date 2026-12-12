/** The two controls of the opt-out confirmation: Done and the preferences link. */
import { closeOptOutConfirmation } from '@inth/sdk/surface-actions';
import {
	resolveOptOutCopy,
	resolvePreferenceControlLabels,
} from '@inth/sdk/surface-state';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import type { JSX } from '@solidjs/web';
import { children, createMemo, omit } from 'solid-js';
import type { Component } from 'solid-js';

import { useTranslations } from '../../component-hooks/use-translations';
import { useKernel } from '../../context';
import { useSetActiveUI } from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { callHandler } from '../../primitives/dom-props';
import { useUIConfig } from '../../use-ui-config';
import {
	getSlotProps,
	mergeSlotProps,
	mergeSlotStyle,
} from '../../utils/merge-slot-props';
import { useOptOutConfirmationClose } from './close-context';

/** Props for {@link OptOutConfirmationDoneButton}. */
export interface OptOutConfirmationDoneButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * The button that closes the opt-out confirmation. An `onClick` that calls
 * `preventDefault()` keeps it open. It takes the
 * `opt-out-confirmation.doneButton` part over `button.primary`.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationDoneButton: Component<
	OptOutConfirmationDoneButtonProps
> = (props) => {
	const kernel = useKernel();
	const rootClose = useOptOutConfirmationClose();
	const close = rootClose ?? (() => closeOptOutConfirmation(kernel));
	const translations = useTranslations();
	const config = useUIConfig();
	const theme = useTheme();
	const noStyle = () => Boolean(props.noStyle ?? theme().noStyle);
	const primary = useSlotProps(
		() => 'button.primary',
		() => ({ baseClass: buttonStyles.button, noStyle: noStyle() })
	);
	const slot = createMemo(() =>
		mergeSlotProps(
			getSlotProps(config().components, 'opt-out-confirmation.doneButton'),
			{
				baseClass: primary().class,
				class: props.class,
				noStyle: noStyle(),
				style: mergeSlotStyle(primary().style, props.style),
			}
		)
	);
	const own = children(() => props.children);
	const rest = omit(
		props,
		'children',
		'class',
		'noStyle',
		'onClick',
		'style',
		'type'
	);

	return (
		<button
			// oxlint-disable-next-line react/button-has-type -- `type` is always set: the caller's, or `button`.
			type={props.type ?? 'button'}
			data-mode={noStyle() ? undefined : 'filled'}
			data-size={noStyle() ? undefined : 'small'}
			data-variant={noStyle() ? undefined : 'primary'}
			{...slot()}
			data-testid="opt-out-confirmation-done-button"
			onClick={(event) => {
				callHandler(props.onClick, event);
				if (!event.defaultPrevented) {
					close();
				}
			}}
			{...rest}
		>
			{own() ?? resolveOptOutCopy(translations()).done}
		</button>
	);
};

const PREFERENCES_HASH = '#inth-preferences';

/** Props for {@link OptOutConfirmationPreferencesLink}. */
export interface OptOutConfirmationPreferencesLinkProps extends JSX.AnchorHTMLAttributes<HTMLAnchorElement> {
	/** Drop the stock class. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
}

/**
 * The link from the opt-out confirmation to the full preference center.
 * An `onClick` that calls `preventDefault()` keeps the preferences
 * closed. It takes the `opt-out-confirmation.preferencesLink` part.
 *
 * It needs an `InthProvider` above it.
 */
export const OptOutConfirmationPreferencesLink: Component<
	OptOutConfirmationPreferencesLinkProps
> = (props) => {
	const translations = useTranslations();
	const setActiveUI = useSetActiveUI();
	const rootClose = useOptOutConfirmationClose();
	const theme = useTheme();
	const slot = useSlotProps(
		() => 'opt-out-confirmation.preferencesLink',
		() => ({
			baseClass: styles.preferencesLink,
			class: props.class,
			noStyle: Boolean(props.noStyle ?? theme().noStyle),
			style: props.style,
		})
	);
	const own = children(() => props.children);
	const rest = omit(props, 'children', 'class', 'noStyle', 'onClick', 'style');

	return (
		<a
			href={PREFERENCES_HASH}
			{...slot()}
			data-testid="opt-out-confirmation-preferences-link"
			onClick={(event) => {
				callHandler(props.onClick, event);
				if (!event.defaultPrevented) {
					event.preventDefault();
					// Open the settings first, so the confirmation does not
					// hand focus back to its opener on the way out.
					setActiveUI('dialog');
					rootClose?.();
				}
			}}
			{...rest}
		>
			{own() ?? resolvePreferenceControlLabels(translations()).preferences}
		</a>
	);
};
