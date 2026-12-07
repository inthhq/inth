/**
 * Run something once a view has been at least half on screen for a frame,
 * which is when a surface or a persistent link counts as delivered
 * (impl/sdk.md §4.6 "Delivery", spec §10.4).
 *
 * React Native has no intersection observer, so a view is measured in the
 * window one frame after it lays out, and its rectangle is held against
 * what can show it: the window, cut down to the scroll container it sits
 * in. It is measured again whenever that may have changed: its own layout,
 * the surface finishing its presentation, a scroll, a new window size
 * (rotation, split screen), the app coming back to the foreground or a new
 * `key`. Nothing is measured while the app is not active, since nothing is
 * on screen then. A measurement that comes back after a newer one started,
 * after the key changed, after the app left the foreground or after unmount
 * counts for nothing.
 */

import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useRef,
} from 'react';
import type { ComponentRef, RefObject } from 'react';
import { AppState, useWindowDimensions } from 'react-native';
import type { View } from 'react-native';

type Measured = ComponentRef<typeof View>;

/** `[x, y, width, height]` in the window. */
export type WindowRect = readonly [number, number, number, number];

/** The share of a view that must be inside what shows it. */
const VISIBLE_SHARE = 0.5;

/**
 * What a surface tells the views in it: whether it has finished presenting,
 * when what it shows may have moved, and the rectangle a scroll container
 * clips them to.
 */
export interface VisibilitySignal {
	/** Whether anything in it can count as shown yet. */
	readonly ready: () => boolean;
	/** Calls `listener` when what it shows may have moved. */
	readonly subscribe: (listener: () => void) => () => void;
	/** Measures the clipping rectangle in the window; `null` for the window alone. */
	readonly clip: ((report: (rect: WindowRect | null) => void) => void) | null;
}

const ALWAYS: VisibilitySignal = {
	clip: null,
	ready: () => true,
	subscribe: () => () => undefined,
};

export const VisibilityContext = createContext<VisibilitySignal>(ALWAYS);

/** A signal a surface or scroll container controls. */
export interface OwnVisibilitySignal extends VisibilitySignal {
	/** Calls every listener: what it shows may have moved. */
	readonly notify: () => void;
	/** Whether what it holds may count as shown; `true` notifies. */
	readonly setReady: (ready: boolean) => void;
	/** The scroll container it clips to, as mounted. */
	readonly setHost: (host: unknown) => void;
}

/**
 * A signal with its own listeners, inside `parent`'s. `clipped` clips to
 * the host given to `setHost`; `ready` is where it starts.
 */
export const createVisibilitySignal = function createVisibilitySignal({
	clipped = false,
	parent,
	ready: initial = true,
}: {
	readonly clipped?: boolean;
	readonly parent?: VisibilitySignal;
	readonly ready?: boolean;
} = {}): OwnVisibilitySignal {
	const listeners = new Set<() => void>();
	let ready = initial;
	let host: Partial<Measured> | null = null;
	const notify = (): void => {
		for (const listener of [...listeners]) {
			listener();
		}
	};
	return {
		clip: clipped
			? (report) => {
					if (host?.measureInWindow === undefined) {
						report(null);
						return;
					}
					host.measureInWindow((x, y, width, height) => {
						report([x, y, width, height]);
					});
				}
			: null,
		notify,
		ready: () => ready && (parent?.ready() ?? true),
		setHost(next) {
			host = next as Partial<Measured> | null;
		},
		setReady(next) {
			ready = next;
			if (next) {
				notify();
			}
		},
		subscribe(listener) {
			listeners.add(listener);
			const unsubscribe = parent?.subscribe(listener);
			return () => {
				listeners.delete(listener);
				unsubscribe?.();
			};
		},
	};
};

const intersect = (a: WindowRect, b: WindowRect): WindowRect => {
	const left = Math.max(a[0], b[0]);
	const top = Math.max(a[1], b[1]);
	const right = Math.min(a[0] + a[2], b[0] + b[2]);
	const bottom = Math.min(a[1] + a[3], b[1] + b[3]);
	return [left, top, Math.max(0, right - left), Math.max(0, bottom - top)];
};

/** Whether at least half of `view` lies inside `bounds`. */
const halfInside = (view: WindowRect, bounds: WindowRect): boolean => {
	const [, , width, height] = view;
	if (width <= 0 || height <= 0) {
		return false;
	}
	const [, , insideWidth, insideHeight] = intersect(view, bounds);
	return (insideWidth * insideHeight) / (width * height) >= VISIBLE_SHARE;
};

/** The measured view's `ref`, and its `onLayout` handler. */
export type VisibleOnce = readonly [RefObject<Measured | null>, () => void];

/**
 * Call `onVisible` once the view is half on screen for a frame. `null`
 * holds the check, for a view that must not count as delivered yet; a new
 * `key` starts over.
 *
 * @param onVisible - What to run, or `null` to wait.
 * @param key - What was shown; a change measures again.
 * @param signal - What shows the view; default: the nearest surface's.
 * @returns The measured view's `ref` and `onLayout`.
 */
export const useVisibleOnce = function useVisibleOnce(
	onVisible: (() => void) | null,
	key: string,
	signal?: VisibilitySignal
): VisibleOnce {
	const nearest = useContext(VisibilityContext);
	const shownBy = signal ?? nearest;
	const { height, width } = useWindowDimensions();
	const ref = useRef<Measured | null>(null);
	const laidOut = useRef(false);
	const done = useRef<string | null>(null);
	const generation = useRef(0);
	const latest = useRef(onVisible);
	const window = useRef<WindowRect>([0, 0, width, height]);
	useEffect(() => {
		latest.current = onVisible;
	});
	const measure = useCallback(() => {
		if (
			latest.current === null ||
			done.current === key ||
			!laidOut.current ||
			!shownBy.ready() ||
			AppState.currentState !== 'active'
		) {
			return;
		}
		generation.current += 1;
		const mine = generation.current;
		const stale = (): boolean =>
			mine !== generation.current ||
			done.current === key ||
			latest.current === null ||
			AppState.currentState !== 'active';
		const settle = (view: WindowRect, bounds: WindowRect): void => {
			const run = latest.current;
			if (!stale() && run !== null && halfInside(view, bounds)) {
				done.current = key;
				run();
			}
		};
		requestAnimationFrame(() => {
			if (stale()) {
				return;
			}
			// A host without measurement (a test or benchmark stub) never counts a view as shown.
			const host = ref.current as Partial<Measured> | null;
			host?.measureInWindow?.((x, y, w, h) => {
				if (stale()) {
					return;
				}
				const view: WindowRect = [x, y, w, h];
				if (shownBy.clip === null) {
					settle(view, window.current);
					return;
				}
				shownBy.clip((rect) => {
					if (rect !== null) {
						settle(view, intersect(window.current, rect));
					}
				});
			});
		});
	}, [key, shownBy]);
	const handleLayout = useCallback(() => {
		laidOut.current = true;
		measure();
	}, [measure]);
	const waiting = onVisible === null;
	useEffect(() => {
		// A rotation or split screen moves what the window shows.
		window.current = [0, 0, width, height];
		if (!waiting) {
			measure();
		}
	}, [height, measure, waiting, width]);
	useEffect(() => shownBy.subscribe(measure), [measure, shownBy]);
	useEffect(() => {
		const subscription = AppState.addEventListener('change', (state) => {
			if (state === 'active') {
				measure();
			}
		});
		return () => {
			subscription.remove();
		};
	}, [measure]);
	useEffect(
		() => () => {
			// A measurement still in flight after unmount counts for nothing.
			generation.current += 1;
		},
		[]
	);
	return [ref, handleLayout];
};
