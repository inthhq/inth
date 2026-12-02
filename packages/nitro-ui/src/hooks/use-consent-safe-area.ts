/**
 * The bands a consent surface has to keep clear, and how honest the answer is.
 *
 * Inside a NitroUI screen, `InthProvider` reads live safe-area insets directly
 * from `nitro-ui-renderer`'s `useSafeAreaInsets()`. Outside a NitroUI view
 * controller (such as unit tests) or when `safeAreaInsets` is not available,
 * this falls back to a 44-point bottom floor so buttons clear the home indicator.
 */

import { useMemo } from 'react';

import { useConsentSafeAreaInsets } from '../provider/consent-safe-area-context';
import type { ConsentSafeAreaInsets } from '../provider/consent-safe-area-context';

/** Minimum interactive control target and reserved bottom fallback in points. */
export const RESERVED_BOTTOM_INSET = 44;

/** The bands in force, plus whether they came from a live NitroUI measurement. */
export interface ConsentSafeArea extends ConsentSafeAreaInsets {
	/**
	 * Whether {@link ConsentSafeAreaInsets} came from the host / NitroUI screen
	 * rather than from the reserved fallback floor.
	 */
	readonly measured: boolean;
}

/**
 * Resolve the bands a render should lay out against.
 *
 * @param insets - The host's measurements, or `null` when it has none.
 * @returns The bands in force, clamped to non-negative numbers.
 */
export const resolveConsentSafeArea = function resolveConsentSafeArea(
	insets: ConsentSafeAreaInsets | null
): ConsentSafeArea {
	const clamp = (value: number | undefined): number =>
		typeof value === 'number' && Number.isFinite(value) && value > 0
			? value
			: 0;

	if (insets !== null) {
		return {
			bottom: clamp(insets.bottom),
			left: clamp(insets.left),
			measured: true,
			right: clamp(insets.right),
			top: clamp(insets.top),
		};
	}

	return {
		bottom: RESERVED_BOTTOM_INSET,
		left: 0,
		measured: false,
		right: 0,
		top: 0,
	};
};

/**
 * Read the safe-area bands the built-in NitroUI surfaces lay out against.
 */
export const useConsentSafeArea =
	function useConsentSafeArea(): ConsentSafeArea {
		const insets = useConsentSafeAreaInsets();

		return useMemo(() => resolveConsentSafeArea(insets), [insets]);
	};
