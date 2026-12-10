import { getContext, setContext } from 'svelte';

import type { ConsentContextValue } from './consent-context.model';

const CONSENT_CONTEXT_KEY = Symbol('inth-v3-consent');

/** @internal */
export const setRawConsentContext = function setRawConsentContext(
	value: ConsentContextValue
): void {
	setContext(CONSENT_CONTEXT_KEY, value);
};

/** @internal */
export const getOptionalRawConsentContext =
	function getOptionalRawConsentContext(): ConsentContextValue | undefined {
		return getContext<ConsentContextValue | undefined>(CONSENT_CONTEXT_KEY);
	};

/** @internal */
export const getRawConsentContext =
	function getRawConsentContext(): ConsentContextValue {
		const context = getContext<ConsentContextValue | undefined>(
			CONSENT_CONTEXT_KEY
		);
		if (!context) {
			throw new Error(
				'inth: no consent context. Wrap your app with <InthProvider> from @inth/svelte.'
			);
		}
		return context;
	};
