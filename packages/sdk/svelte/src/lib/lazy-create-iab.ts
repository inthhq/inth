/**
 * The package's lazy IAB TCF and GPP factories for the policies session.
 *
 * `<InthProvider>` is imported by every app, IAB or not, so it cannot import
 * `@inth/sdk/iab` statically. {@link lazyCreateIAB} hands back a handle
 * immediately and forwards to `createSessionIAB` once the dynamic import
 * resolves. {@link loadGPP} dynamically imports `createSessionGPP`.
 */

import { createLazyIABFactory } from '@inth/sdk/runtime';
import type { GPPModuleLoader } from '@inth/sdk/runtime';

import type { ProviderIABOptions } from './manager-options.model';

const factory = createLazyIABFactory(async () => {
	const mod = await import('@inth/sdk/iab');
	return { createIAB: mod.createSessionIAB };
});

/** The `createIAB` the provider hands the runtime (`createSessionIAB`). */
export const lazyCreateIAB = factory.create;

/** Resolves once every pending `@inth/sdk/iab` load has settled. */
export const whenIABReady = factory.whenReady;

/**
 * Loads `@inth/sdk/iab/gpp` and supplies `createSessionGPP`. One function for
 * every render, so passing it to the runtime's `update()` never reads as a
 * changed option.
 */
export const loadGPP: GPPModuleLoader = async () => {
	const mod = await import('@inth/sdk/iab/gpp');
	return { createGPP: mod.createSessionGPP };
};

/**
 * Whether IAB is configured for this provider.
 *
 * @param iab - The provider's `iab` option.
 * @returns `true` when the runtime would mount the TCF addon.
 */
export const isIABConfigured = function isIABConfigured(
	iab: ProviderIABOptions | undefined
): boolean {
	return Boolean(iab) && (iab as { enabled?: boolean }).enabled !== false;
};
