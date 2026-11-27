/**
 * Merges a session experiment arm's theme overrides over the host theme for
 * `mountSessionUI`, matching `resolveExperimentTheme` (one-level-deep merge
 * for plain token groups such as `colors`, `consentActions`, `slots`).
 *
 * @internal
 */
import type { Theme } from '@inth/sdk-ui/theme';

const isTokenGroup = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const mergeSessionTheme = function mergeSessionTheme(
	base: Theme | undefined,
	arm: Readonly<Record<string, unknown>> | undefined
): Theme | undefined {
	if (!arm) {
		return base;
	}
	if (!base) {
		return arm as Theme;
	}
	const baseGroups = base as Record<string, unknown>;
	const merged: Record<string, unknown> = { ...baseGroups };
	for (const [key, value] of Object.entries(arm)) {
		if (value === undefined) {
			continue;
		}
		const current = baseGroups[key];
		merged[key] =
			isTokenGroup(current) && isTokenGroup(value)
				? { ...current, ...value }
				: value;
	}
	return merged as Theme;
};
