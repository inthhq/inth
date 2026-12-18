/**
 * Banner taps made on a server-rendered contract-2 banner before it
 * hydrated (impl/sdk.md §2.5 rule 2). The early-tap script records them
 * with the banner root's `data-prompt`, which a session banner sets to its
 * envelope hash; a tap replays only on the banner that shows that
 * envelope, at the time it was made, and is dropped otherwise.
 */

import {
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
} from '@inth/sdk-core/runtime/page-globals';
import type { EarlyConsentTapQueue } from '@inth/sdk-core/runtime/page-globals';

import type { SurfaceController, SurfaceHost } from './envelope-controller';

/** How long a replayed banner may take to close before the hidden markup shows again. */
const LEAVE_TIMEOUT_MS = 3000;

/**
 * Stops the early-tap script and records its last decisive tap into the
 * session, or shows the banner again when there is none to record. A null
 * controller discards a tap the kernel already handled during startup.
 *
 * @returns Stops waiting for the banner to close, and shows the hidden
 * markup again.
 */
export const replayEarlyTaps = function replayEarlyTaps(
	controller: SurfaceController | null,
	host: SurfaceHost,
	view: Window | null = typeof window === 'undefined' ? null : window
): () => void {
	if (view === null) {
		return () => undefined;
	}
	const slots = view as unknown as Record<string, EarlyConsentTapQueue>;
	const queue = slots[EARLY_TAPS_WINDOW_KEY];
	slots[EARLY_TAPS_WINDOW_KEY] = {};
	queue?.stop?.();
	const taps = queue?.taps ?? [];
	const tap =
		[...taps].reverse().find((t) => t.action !== 'customize') ?? taps.at(-1);
	const unhide = () =>
		view.document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
	if (
		!(tap && controller && controller.replayTap(tap, host)) ||
		tap.action === 'customize'
	) {
		unhide();
		return () => undefined;
	}
	const deadline = Date.now() + LEAVE_TIMEOUT_MS;
	let frame = 0;
	const check = () => {
		if (controller.getState().banner === null || Date.now() > deadline) {
			unhide();
			return;
		}
		frame = view.requestAnimationFrame(check);
	};
	frame = view.requestAnimationFrame(check);
	return () => {
		view.cancelAnimationFrame(frame);
		// The hide style must not outlive the wait it belongs to.
		unhide();
	};
};
