/**
 * Run something once a view has been at least half on screen for a frame,
 * which is when a surface or a persistent link counts as delivered
 * (impl/sdk.md §4.6 "Delivery").
 *
 * React Native has no intersection observer, so the view's own layout is
 * the trigger: after it lays out, one frame later, its window rectangle is
 * measured against the window. A view that lays out off screen is checked
 * again on its next layout.
 */

import { useCallback, useEffect, useRef } from 'react';
import type { ComponentRef, RefObject } from 'react';
import { Dimensions } from 'react-native';
import type { View } from 'react-native';

type Measured = ComponentRef<typeof View>;

/** The share of a view that must be inside the window. */
const VISIBLE_SHARE = 0.5;

/** The measured view's `ref`, and its `onLayout` handler. */
export type VisibleOnce = readonly [RefObject<Measured | null>, () => void];

const onScreen = function onScreen(
	x: number,
	y: number,
	width: number,
	height: number
): boolean {
	if (width <= 0 || height <= 0) {
		return false;
	}
	const window = Dimensions.get('window');
	const inside =
		Math.max(0, Math.min(x + width, window.width) - Math.max(x, 0)) *
		Math.max(0, Math.min(y + height, window.height) - Math.max(y, 0));
	return inside / (width * height) >= VISIBLE_SHARE;
};

/**
 * Call `onVisible` once the view is half on screen for a frame. `null`
 * holds the check, for a surface that must not count as delivered yet;
 * a new `key` starts over.
 *
 * @param onVisible - What to run, or `null` to wait.
 * @param key - What was shown; a change measures again.
 * @returns The measured view's `ref` and `onLayout`.
 */
export const useVisibleOnce = function useVisibleOnce(
	onVisible: (() => void) | null,
	key: string
): VisibleOnce {
	const ref = useRef<Measured | null>(null);
	const laidOut = useRef(false);
	const done = useRef<string | null>(null);
	const latest = useRef(onVisible);
	useEffect(() => {
		latest.current = onVisible;
	});
	const measure = useCallback(() => {
		if (latest.current === null || done.current === key) {
			return;
		}
		requestAnimationFrame(() => {
			ref.current?.measureInWindow((x, y, width, height) => {
				const run = latest.current;
				if (
					run !== null &&
					done.current !== key &&
					onScreen(x, y, width, height)
				) {
					done.current = key;
					run();
				}
			});
		});
	}, [key]);
	const handleLayout = useCallback(() => {
		laidOut.current = true;
		measure();
	}, [measure]);
	const waiting = onVisible === null;
	useEffect(() => {
		if (laidOut.current && !waiting) {
			measure();
		}
	}, [measure, waiting]);
	return [ref, handleLayout];
};
