import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { createEffect } from 'solid-js';

import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';

/** A color scheme, or `null` to leave the `inth-dark` class to the site. */
export type ColorScheme = 'light' | 'dark' | 'system' | null;

/**
 * Keeps the `inth-dark` class on `<html>` in step with a color scheme, for
 * as long as the calling owner lives. `InthProvider` does this for its
 * `colorScheme` option; call it for a custom surface outside a provider.
 *
 * @param colorScheme - The scheme, or an accessor of it. Unset mirrors a
 * `dark` class on `<html>`.
 */
export const useColorScheme = function useColorScheme(
	colorScheme?: MaybeAccessor<ColorScheme | undefined>
): void {
	createEffect(
		() => read(colorScheme),
		(scheme) => setupColorScheme(scheme)
	);
};
