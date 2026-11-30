/**
 * Opens the banner when the IAB module has to ask a returning visitor again
 * (`askAgain` on its state: the stored TC string no longer stands).
 *
 * The session owes no first-layer choice then, so the kernel's active UI
 * stays `none` unless someone sets it. Whoever owns the kernel calls this
 * next to the IAB handle it created: the runtime for the browser client,
 * Vue, Svelte, Angular and Astro, and `IABProvider` for React. Setting the
 * active UI there, and not in a stock banner, means a site that draws its
 * own IAB banner from the active UI is opened too.
 *
 * It sets the same flag a first visit sets, so `__tcfapi` listeners are told
 * `cmpuishown` whether or not anything is drawn, as on a first visit.
 *
 * @packageDocumentation
 */

import type { ConsentKernel, KernelIABState } from '../consent-kernel.model';
import { isSessionIABPolicy } from './client-state';

/** The part of an IAB handle this reads. */
export interface IABAskAgainSource {
	readonly getState?: () => Readonly<KernelIABState> | null | undefined;
	readonly subscribe?: (listener: () => void) => () => void;
}

/**
 * Sets the kernel's active UI to the banner once for each time the IAB
 * module asks again. A visitor who closes the banner without answering is
 * not asked again on the same page: they are asked on the next page load,
 * because the stored string is still the old one.
 *
 * @returns Stops watching.
 */
export const openBannerWhenIABAsksAgain = function openBannerWhenIABAsksAgain(
	kernel: Pick<ConsentKernel, 'getSnapshot' | 'set' | 'subscribe'>,
	iab: IABAskAgainSource
): () => void {
	let opened = false;
	const check = (): void => {
		if (iab.getState?.()?.askAgain !== true) {
			opened = false;
			return;
		}
		const snapshot = kernel.getSnapshot();
		if (
			opened ||
			snapshot.policyPending ||
			snapshot.activeUI !== 'none' ||
			!isSessionIABPolicy(snapshot)
		) {
			return;
		}
		opened = true;
		kernel.set.activeUI('banner');
	};
	const stopIAB = iab.subscribe?.(check);
	const stopKernel = kernel.subscribe(check);
	check();
	return () => {
		stopIAB?.();
		stopKernel();
	};
};
