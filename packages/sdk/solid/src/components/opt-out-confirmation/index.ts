/**
 * The opt-out confirmation and its parts.
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- The confirmation's public entry.
import type { Component } from 'solid-js';

import {
	OptOutConfirmationDoneButton,
	OptOutConfirmationPreferencesLink,
} from './buttons';
import { OptOutConfirmationView } from './opt-out-confirmation';
import type { OptOutConfirmationProps } from './opt-out-confirmation';
import { OptOutConfirmationOverlay } from './overlay';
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

/** `OptOutConfirmation` with its parts attached. */
export interface OptOutConfirmationCompoundComponent extends Component<OptOutConfirmationProps> {
	Card: typeof OptOutConfirmationCard;
	Description: typeof OptOutConfirmationDescription;
	Details: typeof OptOutConfirmationDetails;
	DoneButton: typeof OptOutConfirmationDoneButton;
	Footer: typeof OptOutConfirmationFooter;
	Header: typeof OptOutConfirmationHeader;
	Overlay: typeof OptOutConfirmationOverlay;
	PreferencesLink: typeof OptOutConfirmationPreferencesLink;
	Root: typeof OptOutConfirmationRoot;
	Status: typeof OptOutConfirmationStatus;
	Title: typeof OptOutConfirmationTitle;
}

/**
 * The confirmation a one-step opt-out shows (`useOptOut()`): that the
 * opt-out is honored, what it covers, its receipt, a Done button and a
 * link to the full preference center. Mount it once; it opens by itself
 * and returns focus to the control that opened it.
 *
 * Use it as one component, or compose its parts.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <InthProvider options={options}>
 *   <App />
 *   <OptOutConfirmation />
 * </InthProvider>
 * ```
 */
export const OptOutConfirmation: OptOutConfirmationCompoundComponent =
	Object.assign(OptOutConfirmationView, {
		Card: OptOutConfirmationCard,
		Description: OptOutConfirmationDescription,
		Details: OptOutConfirmationDetails,
		DoneButton: OptOutConfirmationDoneButton,
		Footer: OptOutConfirmationFooter,
		Header: OptOutConfirmationHeader,
		Overlay: OptOutConfirmationOverlay,
		PreferencesLink: OptOutConfirmationPreferencesLink,
		Root: OptOutConfirmationRoot,
		Status: OptOutConfirmationStatus,
		Title: OptOutConfirmationTitle,
	});

export {
	OptOutConfirmationCard,
	OptOutConfirmationDescription,
	OptOutConfirmationDetails,
	OptOutConfirmationDoneButton,
	OptOutConfirmationFooter,
	OptOutConfirmationHeader,
	OptOutConfirmationOverlay,
	OptOutConfirmationPreferencesLink,
	OptOutConfirmationRoot,
	OptOutConfirmationStatus,
	OptOutConfirmationTitle,
};
export type {
	OptOutConfirmationDoneButtonProps,
	OptOutConfirmationPreferencesLinkProps,
} from './buttons';
export type { OptOutConfirmationProps } from './opt-out-confirmation';
export type { OptOutConfirmationOverlayProps } from './overlay';
export type {
	OptOutConfirmationBoxProps,
	OptOutConfirmationDescriptionProps,
	OptOutConfirmationDetailsProps,
	OptOutConfirmationTextProps,
} from './parts';
export type { OptOutConfirmationRootProps } from './root';
