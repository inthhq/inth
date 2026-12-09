/**
 * The context that carries the host's safe-area measurements.
 *
 * `InthProvider` reads insets automatically from `nitro-ui-renderer`'s
 * `useSafeAreaInsets()` when rendered inside a NitroUI `ViewControllerContext`,
 * or accepts explicit `safeAreaInsets` from the host app.
 *
 * The value is the raw measurement, never a fallback. Keeping the two apart is
 * what lets {@link useConsentSafeArea} say which one a surface laid out against.
 */

import { createContext, useContext } from 'react';

/** System-reserved bands, in density-independent pixels. */
export interface ConsentSafeAreaInsets {
	/** Band along the bottom edge, such as an iOS home indicator. */
	readonly bottom: number;
	/** Band along the leading edge, which a notch sets in landscape. */
	readonly left: number;
	/** Band along the trailing edge. */
	readonly right: number;
	/** Band along the top edge, such as a status bar or a Dynamic Island. */
	readonly top: number;
}

/**
 * Context holding the insets the host measured, or `null` when it measured
 * nothing.
 */
export const ConsentSafeAreaContext =
	createContext<ConsentSafeAreaInsets | null>(null);

/**
 * Read the insets the nearest {@link InthProvider} was given.
 *
 * @returns The host's measurements, or `null` when the host supplies none.
 */
export const useConsentSafeAreaInsets =
	function useConsentSafeAreaInsets(): ConsentSafeAreaInsets | null {
		return useContext(ConsentSafeAreaContext);
	};
