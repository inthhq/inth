/**
 * Shared deferred-engine scheduler used by `@inth/react`, `@inth/vue`,
 * `@inth/svelte`, `@inth/angular`, and `@inth/astro`.
 *
 * Waits for priority images (or `ENGINE_TIMEOUT_MS`), waking earlier on user
 * input, scroll, or focus outside (or inside) the stock banner.
 *
 * @packageDocumentation
 */

import {
	afterPriorityImages,
	EARLY_TAP_NOTIFY_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
	ENGINE_TIMEOUT_MS,
	SERVER_START_FAILED_EVENT,
} from '@inth/sdk-core/runtime/page-globals';

/** Input events that end the browser's search for a larger contentful paint. */
const PAGE_WAKE_EVENTS = ['pointerdown', 'keydown', 'scroll'] as const;

/** Stock surfaces where focus wakes the engine. */
const SURFACES = `${EARLY_TAP_ROOT},[data-testid="consent-banner-overlay"]`;
const OVERLAY_SELECTOR = '[data-testid="consent-banner-overlay"]';

/** Options customizing {@link scheduleDeferredEngine} per framework adapter. */
export interface ScheduleDeferredEngineOptions {
	/**
	 * Ignore input/focus inside the stock banner root (`EARLY_TAP_ROOT`) so the
	 * adapter can route banner taps without waking the engine prematurely.
	 * @default false
	 */
	readonly ignoreBannerInput?: boolean;
	/**
	 * Optional callback for `pointerdown` inside `EARLY_TAP_ROOT` when
	 * `ignoreBannerInput` is `true` (used by Astro for `data-action` / `data-inth-action`).
	 */
	readonly onBannerPointerDown?: (
		target: Element,
		wakeEngine: () => void
	) => void;
	/** Route taps recorded by the banner's inline early-tap script. */
	readonly onTap?: () => void;
	/** Whether to listen for `SERVER_START_FAILED_EVENT` and wake immediately. */
	readonly listenServerStartFailed?: boolean;
	/** Whether the page should wake immediately (e.g. failed server start). */
	readonly wakeImmediately?: boolean;
}

/**
 * Calls `start` once when the first wake condition fires: priority images
 * finish, the visitor interacts or scrolls, focuses a stock surface, or
 * `ENGINE_TIMEOUT_MS` elapses.
 */
// oxlint-disable-next-line complexity -- Handles shared wake events, early-tap routing, and cleanup in one pass.
export const scheduleDeferredEngine = function scheduleDeferredEngine(
	start: () => void,
	options: ScheduleDeferredEngineOptions = {}
): () => void {
	const {
		ignoreBannerInput = false,
		listenServerStartFailed = false,
		onBannerPointerDown,
		onTap,
		wakeImmediately = false,
	} = options;
	const cleanups: (() => void)[] = [];
	const routes: (() => void)[] = [];
	let done = false;

	const fire = (): void => {
		if (done) {
			return;
		}
		done = true;
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
		start();
	};

	const dispose = (): void => {
		done = true;
		for (const cleanup of [...cleanups.splice(0), ...routes.splice(0)]) {
			cleanup();
		}
	};

	const listen = (
		target: EventTarget,
		type: string,
		handler: (event: Event) => void,
		capture = false
	): void => {
		target.addEventListener(type, handler, capture);
		cleanups.push(() => target.removeEventListener(type, handler, capture));
	};

	const queue = earlyTapQueue();
	if (onTap && queue?.taps) {
		const notify = () => onTap();
		queue[EARLY_TAP_NOTIFY_KEY] = notify;
		routes.push(() => {
			if (queue[EARLY_TAP_NOTIFY_KEY] === notify) {
				Reflect.deleteProperty(queue, EARLY_TAP_NOTIFY_KEY);
			}
		});
	}
	if (onTap && queue?.taps?.length) {
		onTap();
	}

	if (listenServerStartFailed) {
		listen(window, SERVER_START_FAILED_EVENT, fire);
	}

	if (
		window.scrollY > 0 ||
		wakeImmediately ||
		(!ignoreBannerInput && !onTap && queue?.taps?.length)
	) {
		fire();
		return dispose;
	}

	const wake = (event: Event): void => {
		if (!ignoreBannerInput) {
			fire();
			return;
		}
		const target = event.target as Element | null;
		if (!target?.closest?.(EARLY_TAP_ROOT)) {
			fire();
			return;
		}
		if (event.type === 'pointerdown' && onBannerPointerDown) {
			onBannerPointerDown(target, fire);
		}
	};

	for (const type of PAGE_WAKE_EVENTS) {
		listen(window, type, wake, true);
	}

	listen(
		document,
		'focusin',
		(event) => {
			const target = event.target as Element | null;
			if (!target) {
				return;
			}
			if (ignoreBannerInput) {
				if (onBannerPointerDown) {
					if (target.closest?.(OVERLAY_SELECTOR)) {
						fire();
					}
				} else if (
					target.closest?.(SURFACES) &&
					!target.closest?.(EARLY_TAP_ROOT)
				) {
					fire();
				}
			} else if (target.closest?.(SURFACES)) {
				fire();
			}
		},
		true
	);

	cleanups.push(afterPriorityImages(fire, { timeoutMs: ENGINE_TIMEOUT_MS }));
	return dispose;
};

/**
 * Calls `done` once the browser is idle, or after `timeout` at most.
 * Without `requestIdleCallback` (Safari) it schedules a macrotask.
 */
export const whenIdle = function whenIdle(
	done: () => void,
	timeout = 1000
): void {
	const host = window as Window & {
		requestIdleCallback?: (
			callback: () => void,
			options?: { timeout: number }
		) => number;
	};
	if (host.requestIdleCallback) {
		host.requestIdleCallback(done, { timeout });
		return;
	}
	setTimeout(done, 0);
};
