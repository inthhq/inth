/**
 * What the outermost `<InthProvider>` knows about the native screens, for the
 * stock components that hand a choice to them (an IAB TCF policy's).
 */

import { createContext } from 'react';

export interface ConsentPresenting {
	/** The provider's HTTPS privacy policy URL, if it was given one. */
	readonly privacyPolicyUrl: string | undefined;
	/** Whether native opens an owed prompt by itself (`autoPresent`). */
	readonly autoPresents: boolean;
}

export const ConsentPresentingContext = createContext<ConsentPresenting>({
	autoPresents: false,
	privacyPolicyUrl: undefined,
});
