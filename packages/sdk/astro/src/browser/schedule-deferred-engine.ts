/**
 * When the first-load shell loads the consent engine for a visitor who
 * still has to choose.
 *
 * @internal
 */

import {
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_STYLE_ID,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
import { scheduleDeferredEngine as scheduleDeferredEngineBase } from '@inth/sdk/ui/utils/schedule-deferred-engine';

/**
 * Stops the banner's early-tap script and hands back what it recorded.
 * From here the delegated listener sees the banner's clicks.
 *
 * @returns The taps, oldest first; empty without the script.
 * @internal
 */
export const takeEarlyTaps = function takeEarlyTaps(): EarlyConsentTap[] {
	const queue = earlyTapQueue();
	queue?.stop?.();
	return queue?.taps?.splice(0) ?? [];
};

/**
 * The inline script stops the click before it reaches the document's retry
 * listener. Retry the failed load from the script's notification instead.
 * A page-load retry keeps the original choice. A new tap on the restored
 * banner supersedes it, even when the new tap only opens settings.
 * @internal
 */
export const armEarlyTapRetry = (retry: () => void): (() => void) => {
	const queue = earlyTapQueue();
	const taps = queue?.taps;
	if (!queue || !taps) {
		return () => undefined;
	}
	const pending = taps.length;
	const onTap = (): void => {
		taps.splice(0, pending);
		retry();
	};
	queue[EARLY_TAP_NOTIFY_KEY] = onTap;
	return () => {
		if (queue[EARLY_TAP_NOTIFY_KEY] === onTap) {
			Reflect.deleteProperty(queue, EARLY_TAP_NOTIFY_KEY);
		}
	};
};

/** Show the banner again after the early-tap script hid it. @internal */
export const unhideEarlyTap = function unhideEarlyTap(): void {
	document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
};

/**
 * Calls `start` once when the first wake condition fires, routing banner
 * `data-action` / `data-inth-action` presses ahead of their click.
 *
 * @internal
 */
export const scheduleDeferredEngine = function scheduleDeferredEngine(
	start: () => void,
	onPress: (action: string) => void
): () => void {
	return scheduleDeferredEngineBase(start, {
		ignoreBannerInput: true,
		onBannerPointerDown: (target, wakeEngine) => {
			if (target.closest('[data-action]')) {
				wakeEngine();
				return;
			}
			const action = target
				.closest('[data-inth-action]')
				?.getAttribute('data-inth-action');
			if (action) {
				onPress(action);
			}
		},
	});
};
