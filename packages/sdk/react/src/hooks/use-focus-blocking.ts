'use client';

import { resolveFocusBlocking } from '@inth/sdk/ui/utils/surface-parts';
import { useContext } from 'react';

import { GlobalThemeContext } from '~/context/theme-context';

import { useResolvedPresentation } from './use-resolved-presentation';

/**
 * The blocking the IAB banner and dialog ask for through their
 * `scrollLock` and `trapFocus` props, or the provider's. The banner passes
 * it on as `blockUntilChoice`, the dialog as `blocking`. An explicit
 * `presentation.prompt.blockUntilChoice` or `presentation.preferences.blocking`
 * wins over both; then the component's own props, then the provider's.
 *
 * @internal
 */
export const useFocusBlocking = function useFocusBlocking(
	surface: 'prompt' | 'preferences',
	scrollLock: boolean | undefined,
	trapFocus: boolean | undefined
): boolean | undefined {
	const theme = useContext(GlobalThemeContext);
	const presentation = useResolvedPresentation();
	return resolveFocusBlocking(
		surface,
		presentation,
		{ scrollLock, trapFocus },
		theme
	);
};
