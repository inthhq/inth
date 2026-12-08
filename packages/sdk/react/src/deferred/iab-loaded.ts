/**
 * Lightweight IABProvider load registry shared by `boot.ts` and
 * `client-provider.tsx` without pulling SSR boot helpers into SPA chunks.
 *
 * @packageDocumentation
 * @internal
 */

/**
 * Whether `@inth/react/iab` (`IABProvider`) has loaded.
 *
 * @returns `true` when the app renders IAB surfaces.
 * @internal
 */
export const iabProviderLoaded = function iabProviderLoaded(): boolean {
	return (
		(globalThis as Record<symbol, unknown>)[
			Symbol.for('inth.react.iab-provider')
		] === true
	);
};

/**
 * Runs `run` once `@inth/react/iab` has loaded: at once when it has,
 * or when its module evaluates.
 *
 * @param run - Runs once.
 * @internal
 */
export const whenIABProviderLoads = function whenIABProviderLoads(
	run: () => void
): void {
	if (iabProviderLoaded()) {
		run();
		return;
	}
	const host = globalThis as Record<symbol, (() => void)[] | undefined>;
	const key = Symbol.for('inth.react.iab-provider-waiters');
	host[key] = [...(host[key] ?? []), run];
};
