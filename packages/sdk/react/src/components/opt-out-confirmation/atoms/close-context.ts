'use client';

import { createContext, useContext } from 'react';

/**
 * The root's close request: it closes the confirmation view and calls the
 * app's `onClose`. Done and the preferences link use it, so a confirmation
 * whose `open` the app controls closes on them as it does on Escape.
 */
export const OptOutConfirmationCloseContext = createContext<
	(() => void) | null
>(null);

/** The nearest root's close request, or `null` outside a root. */
export const useOptOutConfirmationClose = (): (() => void) | null =>
	useContext(OptOutConfirmationCloseContext);
