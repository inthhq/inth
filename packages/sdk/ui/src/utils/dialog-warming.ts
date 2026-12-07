/**
 * Shared deferred dialog chunk-warming registry and idle/connection checks
 * used by `@inth/react`, `@inth/svelte`, and `@inth/angular`.
 *
 * @packageDocumentation
 */

import { afterPriorityImages } from '@inth/sdk-core/runtime/page-globals';

/**
 * When the deferred consent dialog starts loading before it opens.
 *
 * - `'idle'`: after the page's load event, in browser idle time, while a
 *   button that opens the dialog is mounted. Also on hover or focus of
 *   such a button.
 * - `'intent'`: only on hover or focus of a button that opens the dialog.
 */
export type DialogPreload = 'idle' | 'intent';

interface NetworkInformationLike {
	effectiveType?: string;
	saveData?: boolean;
}

const SLOW_CONNECTIONS = new Set(['slow-2g', '2g']);
// Safari has no requestIdleCallback; a short delay after load stands in.
const IDLE_FALLBACK_DELAY_MS = 200;

/**
 * Whether idle warming is allowed on the visitor's current connection.
 * Stays off when offline, Save-Data is enabled, or on 2G-class connections.
 */
export const idleWarmingAllowed = function idleWarmingAllowed(): boolean {
	if (typeof navigator === 'undefined' || navigator.onLine === false) {
		return false;
	}
	const { connection } = navigator as Navigator & {
		connection?: NetworkInformationLike;
	};
	if (connection?.saveData === true) {
		return false;
	}
	return !SLOW_CONNECTIONS.has(connection?.effectiveType ?? '');
};

/**
 * Runs `run` in the first idle period after the page's `load` event
 * (optionally waiting for priority images first). Returns a cancel handle.
 */
export const afterPageLoadIdle = function afterPageLoadIdle(
	run: () => void,
	options: { waitForPriorityImages?: boolean } = {}
): () => void {
	let cancelled = false;
	let idle: number | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancelImages: (() => void) | undefined;

	const runOnce = (): void => {
		if (!cancelled) {
			run();
		}
	};
	const scheduleIdle = (): void => {
		if (cancelled) {
			return;
		}
		if (typeof window.requestIdleCallback === 'function') {
			idle = window.requestIdleCallback(runOnce);
		} else {
			timer = window.setTimeout(runOnce, IDLE_FALLBACK_DELAY_MS);
		}
	};
	const afterLoad = (): void => {
		if (options.waitForPriorityImages) {
			cancelImages = afterPriorityImages(scheduleIdle);
		} else {
			scheduleIdle();
		}
	};

	if (document.readyState === 'complete') {
		afterLoad();
	} else {
		window.addEventListener('load', afterLoad, { once: true });
	}
	return () => {
		cancelled = true;
		window.removeEventListener('load', afterLoad);
		cancelImages?.();
		if (idle !== undefined) {
			window.cancelIdleCallback?.(idle);
		}
		if (timer !== undefined) {
			window.clearTimeout(timer);
		}
	};
};

/**
 * Runs `run` in the first idle period after the page's load event when idle
 * loading is allowed for the visitor's connection.
 */
export const whenPageIdle = function whenPageIdle(run: () => void): () => void {
	if (typeof window === 'undefined' || !idleWarmingAllowed()) {
		return () => undefined;
	}
	return afterPageLoadIdle(() => {
		if (idleWarmingAllowed()) {
			run();
		}
	});
};

export interface DialogWarmerRegistry {
	readonly register: (warmer: () => void) => () => void;
	readonly warm: () => void;
	readonly holdIdle: (preload?: DialogPreload) => () => void;
	readonly reset: (options?: { clearWarmers?: boolean }) => void;
}

/**
 * Create a module-scoped dialog chunk-warming registry shared by openers and
 * lazy dialog mounts.
 */
export const createDialogWarmer = function createDialogWarmer(
	options: { waitForPriorityImages?: boolean } = {}
): DialogWarmerRegistry {
	const warmers = new Set<() => void>();
	let warmed = false;
	let activeGates = 0;
	/** Cancels the idle warm scheduled, while one is. */
	let cancelIdle: (() => void) | null = null;

	const warm = (): void => {
		warmed = true;
		for (const warmer of warmers) {
			warmer();
		}
	};

	const warmWhenIdle = (): void => {
		cancelIdle = null;
		if (activeGates > 0 && idleWarmingAllowed()) {
			warm();
		}
	};

	const scheduleIdleWarm = (): void => {
		if (cancelIdle || warmed || !idleWarmingAllowed()) {
			return;
		}
		cancelIdle = afterPageLoadIdle(warmWhenIdle, options);
	};

	return {
		holdIdle(preload?: DialogPreload) {
			if ((preload ?? 'idle') !== 'idle' || typeof window === 'undefined') {
				return () => undefined;
			}
			activeGates += 1;
			scheduleIdleWarm();
			let released = false;
			return () => {
				if (!released) {
					released = true;
					activeGates -= 1;
				}
			};
		},
		register(warmer) {
			warmers.add(warmer);
			if (warmed) {
				warmer();
			}
			return () => {
				warmers.delete(warmer);
			};
		},
		reset(resetOptions = {}) {
			if (resetOptions.clearWarmers) {
				warmers.clear();
			}
			warmed = false;
			activeGates = 0;
			cancelIdle?.();
			cancelIdle = null;
		},
		warm,
	};
};
