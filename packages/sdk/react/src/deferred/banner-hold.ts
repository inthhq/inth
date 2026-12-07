/**
 * Keeps a deferred root's stock banner as the server's markup after the
 * engine attaches, until the visitor reaches for it.
 *
 * The server banner already answers taps: its early-tap script records
 * them and hides it. Hydrating it as the engine's banner costs a long task
 * on a phone, so that waits for the first press, key or focus on the
 * banner, an open of the settings, or an engine state the markup no longer
 * shows. Until then the engine's controller records an accept, reject or
 * dismiss made on the markup, and the markup stays hidden.
 *
 * Woken, the banner first hydrates in place against the values the root
 * had when it hydrated (see `surface-with-parts.tsx`), then takes the
 * engine's surface in a later commit. Focus inside the banner stays on the
 * same control.
 *
 * @packageDocumentation
 * @internal
 */

import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
import {
	EARLY_TAP_HOLD_PRESSES_KEY,
	EARLY_TAP_ROOT,
	earlyTapQueue,
} from '@inth/sdk/runtime/page-globals';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';

import type { SessionSurface } from '../context/session-surface-context';

/**
 * - `pending`: the engine has not attached.
 * - `held`: the banner stays the server's markup.
 * - `woken`: the banner hydrates against the values it hydrated with.
 * - `live`: the banner renders against the root's current values.
 *
 * @internal
 */
export type BannerHoldState = 'pending' | 'held' | 'woken' | 'live';

/** What the root gives its banner hold. @internal */
export interface BannerHoldHost {
	/** The engine's surface, as the engine last published it. */
	surface: () => SessionSurface | null;
	/** The page's `activeUI`. */
	activeUI: () => string | null | undefined;
	/** Calls `listener` on each snapshot. Returns an unsubscribe. */
	subscribe: (listener: () => void) => () => void;
	/** Settles once the engine attached. */
	ready: PromiseLike<unknown>;
	/** The engine recorded a tap on the markup: the root takes the taps. */
	claimTaps: () => void;
	/** Ids of the styles that hide a tapped banner. */
	hiddenStyleIds: readonly string[];
}

/** @internal */
export interface BannerHold {
	state: () => BannerHoldState;
	/** Whether a held banner woke: the engine wants it on screen. */
	woke: () => boolean;
	/** Calls `listener` when `state` changes. Returns an unsubscribe. */
	subscribe: (listener: () => void) => () => void;
	/**
	 * A banner hydrates over the server's markup. Without one nothing is
	 * held, and the banner renders as the engine attaches.
	 */
	claim: () => void;
	/** Settles once the banner may hydrate. */
	released: () => Promise<void>;
	/** The banner hydrated: it may take the root's current values. */
	hydrated: () => void;
	/**
	 * Whether the banner hydrates over the markup before it takes the root's
	 * current values. When the engine no longer shows what the markup does,
	 * it takes them first, and React renders the banner anew.
	 */
	inPlace: () => boolean;
	/** The root's current values reached the banner: it may load. */
	liveCommitted: () => void;
	/**
	 * Records the visitor's accept, reject or dismiss on the held markup
	 * through the engine. Returns `false`, and wakes the banner so it
	 * replays the taps itself, when it cannot.
	 */
	takeTaps: (taps: readonly EarlyConsentTap[]) => boolean;
	/** Compares the engine's state with the markup again. */
	check: () => void;
	/** Puts focus back on its control when a render replaced the element. */
	keepFocus: () => void;
	dispose: () => void;
}

/** The banner actions the early-tap script records and hides it for. */
const DECIDES = new Set(['accept', 'reject', 'dismiss']);

/** How long a recorded tap may take to close the engine's banner. */
const RECORD_MS = 3000;

const decides = (target: Element): boolean =>
	DECIDES.has(
		target.closest('[data-action]')?.getAttribute('data-action') ?? ''
	);

const holdPresses = (hold: boolean): void => {
	const queue = earlyTapQueue();
	if (queue) {
		queue[EARLY_TAP_HOLD_PRESSES_KEY] = hold ? 1 : 0;
	}
};

const queuedTaps = (): number => earlyTapQueue()?.taps?.length ?? 0;

/**
 * The page's one server banner, unless it blocks the page: a blocking
 * banner traps focus and locks scrolling only once it hydrates.
 */
const holdableBanner = (): Element | null => {
	const roots = document.querySelectorAll(EARLY_TAP_ROOT);
	const root = roots.length === 1 ? roots[0] : undefined;
	return root && root.getAttribute('data-blocking') !== 'true' ? root : null;
};

/** Finds the same control in a later render of the banner. */
const sameControl = (element: Element): Element | null => {
	const testid = element.getAttribute('data-testid');
	const banner = document.querySelector(EARLY_TAP_ROOT);
	return testid && banner
		? banner.querySelector(`[data-testid="${CSS.escape(testid)}"]`)
		: null;
};

/** @internal */
export const createBannerHold = function createBannerHold(
	host: BannerHoldHost
): BannerHold {
	let state: BannerHoldState = 'pending';
	let woke = false;
	let inPlace = true;
	let claimed = false;
	let root: Element | null = null;
	/** The control inside the banner that last had focus. */
	let focused: Element | null = null;
	/** A press on accept, reject or dismiss is under way. */
	let pressing = false;
	/** Until then a tap the engine records may still close its banner. */
	let recordingUntil = 0;
	const listeners = new Set<() => void>();
	const cleanups: (() => void)[] = [];
	/** Releases the controller's count of the markup as a mounted banner. */
	let unmountMarkup: (() => void) | undefined;
	let release: () => void = () => undefined;
	const releasedPromise = new Promise<void>((resolve) => {
		release = resolve;
	});

	const setState = (next: BannerHoldState): void => {
		state = next;
		for (const listener of listeners) {
			listener();
		}
	};

	const stopWatching = (): void => {
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
	};

	const hidden = (): boolean =>
		host.hiddenStyleIds.some((id) => document.getElementById(id) !== null);

	/**
	 * Whether the page holds the server's banner markup, and the engine
	 * shows the banner it shows.
	 */
	const freshMarkup = (): boolean => {
		const shown = host.surface()?.banner;
		const markup = root ?? document.querySelector(EARLY_TAP_ROOT);
		return Boolean(
			shown &&
			markup &&
			host.activeUI() === 'banner' &&
			markup.getAttribute('data-prompt') === shown.view.envelope.hash
		);
	};

	/**
	 * Lets the banner load. Over markup that still shows the engine's state
	 * it hydrates in place first; otherwise the root's current values go
	 * first, and it loads once they committed (`liveCommitted`).
	 */
	const releaseBanner = (): void => {
		inPlace = !claimed || freshMarkup();
		if (!claimed) {
			holdPresses(false);
		}
		if (inPlace && claimed) {
			setState('woken');
		} else {
			setState('live');
		}
		if (inPlace) {
			release();
		}
	};

	const wake = (): void => {
		if (state !== 'held') {
			return;
		}
		stopWatching();
		const active = document.activeElement;
		if (active && root?.contains(active)) {
			focused = active;
		}
		woke = true;
		releaseBanner();
	};

	const check = (): void => {
		if (state !== 'held') {
			return;
		}
		const surface = host.surface();
		const shown = surface?.banner;
		if (
			!root?.isConnected ||
			host.activeUI() === 'dialog' ||
			// The engine closed the banner the markup still shows.
			(shown === null && !hidden()) ||
			// It shows another envelope than the markup.
			(shown &&
				shown.view.envelope.hash !== root.getAttribute('data-prompt')) ||
			// It still shows the banner a tap hid, and recorded no choice.
			(shown && hidden() && queuedTaps() === 0 && Date.now() > recordingUntil)
		) {
			wake();
		}
	};

	const inside = (target: EventTarget | null): target is Element =>
		target instanceof Element && root !== null && root.contains(target);

	const listen = (
		target: EventTarget,
		type: string,
		handler: (event: Event) => void
	): void => {
		target.addEventListener(type, handler, true);
		cleanups.push(() => target.removeEventListener(type, handler, true));
	};

	const hold = (banner: Element, surface: SessionSurface): void => {
		root = banner;
		setState('held');
		// As before the engine loaded: presses on the banner's buttons stop at
		// the tap script, or React tries to hydrate the banner at each one.
		holdPresses(true);
		// Window listeners run before the tap script's, which stops some.
		listen(window, 'pointerdown', (event) => {
			if (!inside(event.target)) {
				return;
			}
			if (decides(event.target)) {
				// The tap script answers it on the markup.
				pressing = true;
				return;
			}
			wake();
		});
		const endPress = (): void => {
			pressing = false;
		};
		listen(window, 'click', endPress);
		listen(window, 'pointercancel', endPress);
		listen(window, 'keydown', (event) => {
			if (inside(event.target)) {
				wake();
			}
		});
		listen(document, 'focusin', (event) => {
			// The focus a press on accept or reject gives its button needs
			// nothing; focus from the keyboard or a screen reader does.
			if (inside(event.target) && !pressing) {
				wake();
			}
		});
		// The markup's carriers deliver their notices once seen, as the
		// hydrated banner's do.
		for (const carrier of banner.querySelectorAll('[data-inth-carrier]')) {
			const ref = surface.carrierRef(
				carrier.getAttribute('data-inth-carrier') as CarrierId
			);
			ref(carrier);
			cleanups.push(() => ref(null));
		}
		// The markup is the banner on screen. The hydrated banner registers
		// itself, so this count goes once it renders live.
		unmountMarkup = surface.controller.mountBanner();
		cleanups.push(host.subscribe(check));
		check();
	};

	const decide = (): void => {
		const banner = claimed ? holdableBanner() : null;
		const surface = host.surface();
		// A tap the engine's banner must replay, such as Customize before the
		// engine loaded, needs that banner now.
		if (banner && surface && queuedTaps() === 0) {
			hold(banner, surface);
			return;
		}
		releaseBanner();
	};

	let releasing: Promise<void> | undefined;

	return {
		check,
		claim: () => {
			claimed = true;
		},
		dispose: () => {
			stopWatching();
			holdPresses(false);
			unmountMarkup?.();
			unmountMarkup = undefined;
			listeners.clear();
		},
		hydrated: () => {
			holdPresses(false);
			if (state !== 'woken') {
				return;
			}
			setState('live');
			// After the live render, whose banner counts itself as mounted.
			queueMicrotask(() => {
				unmountMarkup?.();
				unmountMarkup = undefined;
			});
		},
		inPlace: () => inPlace,
		keepFocus: () => {
			const before = focused;
			if (!before || before.isConnected) {
				return;
			}
			const active = document.activeElement;
			if (active !== null && active !== document.body) {
				return;
			}
			const same = sameControl(before);
			if (same instanceof HTMLElement) {
				same.focus({ preventScroll: true });
				focused = same;
			}
		},
		liveCommitted: () => {
			if (state === 'live') {
				holdPresses(false);
				release();
			}
		},
		released: () => {
			releasing ??= (async () => {
				await host.ready;
				if (state === 'pending') {
					decide();
				}
				await releasedPromise;
			})();
			return releasing;
		},
		state: () => state,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		takeTaps: (taps) => {
			if (state !== 'held') {
				return false;
			}
			const decided = taps.filter((entry) => entry.action !== 'customize');
			const tap = decided[decided.length - 1];
			const surface = host.surface();
			if (
				tap &&
				DECIDES.has(tap.action) &&
				surface?.controller.replayTap(
					{ action: tap.action, at: tap.at, prompt: tap.prompt },
					surface.host
				) === true
			) {
				recordingUntil = Date.now() + RECORD_MS;
				host.claimTaps();
				// Wakes the banner if the engine has not closed it by then.
				const timer = setTimeout(check, RECORD_MS + 1);
				cleanups.push(() => clearTimeout(timer));
				return true;
			}
			wake();
			return false;
		},
		woke: () => woke,
	};
};
