import type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';
import type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
import type { ReactNode } from 'react';

import type { ClassNameStyle } from '~/types/theme';

/**
 * Icon rendered by a consent dialog trigger control.
 *
 * - `'privacy-choices'` - The choicemark (https://choicemark.org), the default
 * - `'branding'` - Shows c15t or INTH logo based on branding setting
 * - `'fingerprint'` - Generic fingerprint/privacy icon
 * - `'settings'` - Generic settings/gear icon
 * - `ReactNode` - Custom icon element
 */
export type TriggerIcon =
	| 'privacy-choices'
	| 'branding'
	| 'fingerprint'
	| 'settings'
	| ReactNode;

export type TriggerSize = 'sm' | 'md' | 'lg';

/**
 * Layout direction for the consent dialog trigger toolbar.
 */
export type TriggerOrientation = 'horizontal' | 'vertical';

/**
 * Props for the single-button ConsentBannerTrigger component.
 */
export interface ConsentBannerTriggerProps {
	/**
	 * Icon to display in the trigger button.
	 *
	 * @default 'privacy-choices'
	 */
	icon?: TriggerIcon;

	/**
	 * Default corner position for the trigger.
	 * User can drag to any corner and the position will be remembered.
	 *
	 * @default 'bottom-right'
	 */
	defaultPosition?: CornerPosition;

	/**
	 * Whether to persist the user's position preference in localStorage.
	 *
	 * @default true
	 */
	persistPosition?: boolean;

	className?: string;

	/**
	 * When true, removes default styling.
	 *
	 * @default false
	 */
	noStyle?: boolean;

	/**
	 * Controls when the trigger is visible.
	 *
	 * @default 'always'
	 */
	showWhen?: ConsentBannerTriggerVisibility;

	/**
	 * Size of the trigger button.
	 *
	 * @default 'md'
	 */
	size?: TriggerSize;

	/**
	 * Callback fired when the trigger is clicked, before opening the dialog.
	 */
	onClick?: () => void;

	/**
	 * Callback fired when the corner position changes.
	 */
	onPositionChange?: (position: CornerPosition) => void;
}

/**
 * A custom action displayed in ConsentBannerTriggerToolbar.
 */
export interface ConsentBannerTriggerToolbarAction {
	/** Stable key for the action. */
	id: string;

	/** Accessible name announced for the action button. */
	label: string;

	icon: TriggerIcon;

	onSelect: () => void;

	disabled?: boolean;

	/** Whether the action represents a currently active toggle state. */
	pressed?: boolean;

	className?: string;

	style?: ClassNameStyle['style'];
}

/**
 * Customization for the toolbar's built-in privacy preferences action.
 */
export interface ConsentBannerTriggerToolbarPreferences {
	/**
	 * Icon displayed in the preferences button.
	 *
	 * @default 'privacy-choices'
	 */
	icon?: TriggerIcon;

	/** Callback fired before the preferences dialog opens. */
	onSelect?: () => void;

	className?: string;

	style?: ClassNameStyle['style'];
}

/**
 * Props for the standalone ConsentBannerTriggerToolbar component.
 */
export interface ConsentBannerTriggerToolbarProps extends Omit<
	ClassNameStyle,
	'baseClassName'
> {
	/**
	 * App-owned actions rendered alongside the built-in preferences action.
	 *
	 * @default []
	 */
	actions?: readonly ConsentBannerTriggerToolbarAction[];

	/**
	 * Customization for the built-in preferences action. The toolbar renders
	 * at most one preferences action; `showWhen` decides whether it is shown.
	 */
	preferences?: ConsentBannerTriggerToolbarPreferences;

	/**
	 * Layout direction for the toolbar.
	 *
	 * @default 'horizontal'
	 */
	orientation?: TriggerOrientation;

	/**
	 * Default corner position for the toolbar.
	 *
	 * @default 'bottom-right'
	 */
	defaultPosition?: CornerPosition;

	/**
	 * Whether to persist the user's position preference in localStorage.
	 *
	 * @default true
	 */
	persistPosition?: boolean;

	/**
	 * Controls when the built-in preferences action is visible. App-owned
	 * `actions` always render, so a theme toggle stays available while a
	 * prompt is owed; `after-consent` hides only the preferences action until
	 * the visitor has answered, and `never` omits it. The toolbar renders
	 * nothing only when it has no visible item.
	 *
	 * @default 'always'
	 */
	showWhen?: ConsentBannerTriggerVisibility;

	/**
	 * Size of each toolbar action.
	 *
	 * @default 'md'
	 */
	size?: TriggerSize;

	/**
	 * Callback fired when the corner position changes.
	 */
	onPositionChange?: (position: CornerPosition) => void;
}

export type { CornerPosition };
