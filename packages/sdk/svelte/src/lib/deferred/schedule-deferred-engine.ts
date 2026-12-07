/**
 * When the SvelteKit `InthProvider` loads the consent engine for a visitor who
 * still has to choose.
 *
 * @packageDocumentation
 * @internal
 */

import {
	scheduleDeferredEngine as scheduleDeferredEngineBase,
	whenIdle,
} from '@inth/sdk/ui/utils/schedule-deferred-engine';

export { whenIdle };

/** The stock dialog or reopened settings banner root. @internal */
export const DIALOG_ROOT =
	'[data-testid="consent-banner-root"][data-reopened="true"], [data-testid="consent-dialog-root"]';

/**
 * Calls `start` once when the first wake condition outside the banner fires.
 *
 * @internal
 */
export const scheduleDeferredEngine = function scheduleDeferredEngine(
	start: () => void
): () => void {
	return scheduleDeferredEngineBase(start, { ignoreBannerInput: true });
};
