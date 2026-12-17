/**
 * When the Nuxt plugin's deferred context loads the consent engine for a
 * visitor who still has to choose.
 *
 * @packageDocumentation
 * @internal
 */

import { scheduleDeferredEngine as scheduleDeferredEngineBase } from '@inth/sdk/ui/utils/schedule-deferred-engine';

/**
 * Calls `start` once when the first wake condition fires, routing banner
 * early taps to `onTap`.
 *
 * @internal
 */
export const scheduleDeferredEngine = function scheduleDeferredEngine(
	start: () => void,
	onTap: () => void
): () => void {
	return scheduleDeferredEngineBase(start, {
		afterPaint: true,
		ignoreBannerInput: true,
		onTap,
	});
};
