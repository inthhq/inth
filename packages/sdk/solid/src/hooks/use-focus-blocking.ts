import { resolveFocusBlocking } from '@inth/sdk/ui/utils/surface-parts';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useResolvedPresentation } from '../hooks';
import { useTheme } from './use-theme';

/**
 * The blocking the IAB banner and dialog ask for through their
 * `scrollLock` and `trapFocus` props, or the provider's. The banner passes
 * it on as `blockUntilChoice`, the dialog as `blocking`. An explicit
 * `presentation.prompt.blockUntilChoice` or
 * `presentation.preferences.blocking` wins over both; then the component's
 * own props, then the provider's.
 *
 * @param surface - Which presentation setting can override the result.
 * @param local - Returns the component's own `scrollLock` and `trapFocus`.
 * @returns An accessor of the blocking; `undefined` leaves it to the
 * presentation.
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useFocusBlocking = function useFocusBlocking(
	surface: 'prompt' | 'preferences',
	local: () => { scrollLock?: boolean; trapFocus?: boolean }
): Accessor<boolean | undefined> {
	const theme = useTheme();
	const presentation = useResolvedPresentation();
	return createMemo(() =>
		resolveFocusBlocking(surface, presentation(), local(), theme())
	);
};
