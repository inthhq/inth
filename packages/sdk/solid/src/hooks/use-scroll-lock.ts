import { setupScrollLock } from '@inth/sdk/ui/utils/dom';
import { createEffect } from 'solid-js';

import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/**
 * Locks page scroll while `shouldLock` is true, as the stock banner does
 * when its policy is blocking. Locks are counted, so a banner and a dialog
 * can both hold one and the page scrolls again only when both release.
 * Disposing the calling owner releases the lock.
 *
 * @param shouldLock - Whether to lock, or an accessor of it.
 * @example
 * ```tsx
 * useScrollLock(() => props.open && props.blocking);
 * ```
 */
export const useScrollLock = function useScrollLock(
	shouldLock: MaybeAccessor<boolean>
): void {
	createEffect(
		() => read(shouldLock),
		(locked) => (locked ? setupScrollLock() : undefined)
	);
};
