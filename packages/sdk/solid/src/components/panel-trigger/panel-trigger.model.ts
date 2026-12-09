import type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';
import type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
import type { JSX } from '@solidjs/web';

import type { SlotStyleInput } from '../../utils/merge-slot-props';

/**
 * The icon a trigger control draws.
 *
 * - `'privacy-choices'`: the choicemark (https://choicemark.org), the
 *   default.
 * - `'branding'`: the c15t or Inth mark, by the backend's branding.
 * - `'fingerprint'`: a fingerprint.
 * - `'settings'`: a gear.
 * - An element: a custom icon.
 */
export type TriggerIcon =
	| 'privacy-choices'
	| 'branding'
	| 'fingerprint'
	| 'settings'
	| JSX.Element;

/** The size of a trigger control. */
export type TriggerSize = 'sm' | 'md' | 'lg';

/** The direction the trigger toolbar lays its items out in. */
export type TriggerOrientation = 'horizontal' | 'vertical';

/** Props for the single-button `ConsentBannerTrigger`. */
export interface ConsentBannerTriggerProps {
	/**
	 * The icon in the button.
	 *
	 * @defaultValue 'privacy-choices'
	 */
	icon?: TriggerIcon;
	/**
	 * The corner the trigger starts in. The visitor can drag it to any
	 * corner, and that corner is remembered.
	 *
	 * @defaultValue 'bottom-right'
	 */
	defaultPosition?: CornerPosition;
	/**
	 * Keep the corner the visitor chose in `localStorage`.
	 *
	 * @defaultValue true
	 */
	persistPosition?: boolean;
	/** A class for the button. */
	class?: JSX.ClassValue;
	/**
	 * Drop the stock classes.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
	/**
	 * When the trigger shows.
	 *
	 * @defaultValue 'always'
	 */
	showWhen?: ConsentBannerTriggerVisibility;
	/**
	 * The size of the button.
	 *
	 * @defaultValue 'md'
	 */
	size?: TriggerSize;
	/** Called when the trigger is pressed, before the dialog opens. */
	onClick?: () => void;
	/** Called with the corner the trigger moved to. */
	onPositionChange?: (position: CornerPosition) => void;
}

/** A custom action of `ConsentBannerTriggerToolbar`. */
export interface ConsentBannerTriggerToolbarAction {
	/** Stable key for the action. */
	id: string;
	/** The accessible name of the action's button. */
	label: string;
	/** The icon in the button. */
	icon: TriggerIcon;
	/** Called when the action is pressed. */
	onSelect: () => void;
	/** Disables the button and takes it out of the arrow-key order. */
	disabled?: boolean;
	/** Whether the action stands for a toggle that is on. */
	pressed?: boolean;
	/** A class for the button. */
	class?: JSX.ClassValue;
	/** Inline styles for the button. */
	style?: SlotStyleInput;
}

/** Customization of the toolbar's built-in privacy preferences action. */
export interface ConsentBannerTriggerToolbarPreferences {
	/**
	 * The icon in the preferences button.
	 *
	 * @defaultValue 'privacy-choices'
	 */
	icon?: TriggerIcon;
	/** Called before the preferences dialog opens. */
	onSelect?: () => void;
	/** A class for the button. */
	class?: JSX.ClassValue;
	/** Inline styles for the button. */
	style?: SlotStyleInput;
}

/** Props for the standalone `ConsentBannerTriggerToolbar`. */
export interface ConsentBannerTriggerToolbarProps {
	/**
	 * App-owned actions shown beside the built-in preferences action.
	 *
	 * @defaultValue []
	 */
	actions?: readonly ConsentBannerTriggerToolbarAction[];
	/**
	 * Customization of the built-in preferences action. The toolbar shows
	 * at most one; `showWhen` decides whether it shows.
	 */
	preferences?: ConsentBannerTriggerToolbarPreferences;
	/**
	 * The direction the items are laid out in.
	 *
	 * @defaultValue 'horizontal'
	 */
	orientation?: TriggerOrientation;
	/**
	 * The corner the toolbar starts in.
	 *
	 * @defaultValue 'bottom-right'
	 */
	defaultPosition?: CornerPosition;
	/**
	 * Keep the corner the visitor chose in `localStorage`.
	 *
	 * @defaultValue true
	 */
	persistPosition?: boolean;
	/**
	 * When the built-in preferences action shows. App-owned `actions`
	 * always render, so a theme toggle stays available while a prompt is
	 * owed; `after-consent` hides only the preferences action until the
	 * visitor has answered, and `never` leaves it out. The toolbar renders
	 * nothing only when it has no visible item.
	 *
	 * @defaultValue 'always'
	 */
	showWhen?: ConsentBannerTriggerVisibility;
	/**
	 * The size of each item.
	 *
	 * @defaultValue 'md'
	 */
	size?: TriggerSize;
	/** A class for the toolbar. */
	class?: JSX.ClassValue;
	/** Inline styles for the toolbar. */
	style?: SlotStyleInput;
	/**
	 * Drop the stock classes.
	 *
	 * @defaultValue false
	 */
	noStyle?: boolean;
	/** Called with the corner the toolbar moved to. */
	onPositionChange?: (position: CornerPosition) => void;
}

export type { CornerPosition } from '@inth/sdk/ui/utils/trigger-utils';
