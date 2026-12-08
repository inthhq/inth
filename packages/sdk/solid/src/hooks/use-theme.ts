import { createMemo, useContext } from 'solid-js';
import type { Accessor } from 'solid-js';

import {
	GlobalThemeContext,
	LocalThemeContext,
} from '../context/theme-context';
import type { ThemeContextValue } from '../context/theme-context';

const isIndexableObject = function isIndexableObject(
	value: unknown
): value is Record<string, unknown> {
	return value !== null && typeof value === 'object';
};

const deepMerge = function deepMerge<Target extends object>(
	target: Target,
	source?: Partial<Target> | null
): Target {
	if (!source) {
		return target;
	}
	const result = { ...target };
	for (const key of Object.keys(source) as (keyof Target)[]) {
		const sourceValue = source[key];
		if (sourceValue !== undefined) {
			const targetValue = target[key];
			result[key] =
				isIndexableObject(sourceValue) &&
				!Array.isArray(sourceValue) &&
				isIndexableObject(targetValue) &&
				!Array.isArray(targetValue)
					? (deepMerge(
							targetValue,
							sourceValue as Partial<typeof targetValue>
						) as Target[keyof Target])
					: (sourceValue as Target[keyof Target]);
		}
	}
	return result;
};

/**
 * The theme settings for the calling component: the provider's, with a
 * subtree's `LocalThemeContext` merged over them.
 *
 * @returns An accessor of the settings; the defaults outside a provider.
 */
export const useTheme = function useTheme(): Accessor<ThemeContextValue> {
	const global = useContext(GlobalThemeContext);
	const local = useContext(LocalThemeContext);
	return createMemo(() => deepMerge(global(), local?.() ?? null));
};
