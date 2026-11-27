/**
 * The package's lazy IAB TCF and GPP factories for the policies session.
 *
 * `provideInth()` runs in every app, IAB or not, so it cannot import
 * `@inth/sdk/iab` statically. Both factories dynamically import the session
 * drivers (`createSessionIAB` and `createSessionGPP`) on demand.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	ConsentRuntimeGPPFactory,
	ConsentRuntimeIABFactory,
	GPPModuleLoader,
} from '@inth/sdk/runtime';
import { createLazyIABFactory } from '@inth/sdk/surface-state';

import type { ProviderIABOptions } from './inth-options';

const factory = createLazyIABFactory(async () => {
	const mod = await import('@inth/sdk/iab');
	return { createIAB: mod.createSessionIAB as ConsentRuntimeIABFactory };
});

/** The session `createIAB` factory the provider hands the runtime. @internal */
export const lazyCreateIAB = factory.create;

/**
 * Resolves once every pending `@inth/sdk/iab` load has settled.
 *
 * @returns A promise that settles when the IAB module has loaded.
 */
export const whenIABReady = factory.whenReady;

/**
 * Loads `createSessionGPP` from `@inth/sdk/iab/gpp`. One function for every
 * call, so passing it to the runtime's `update()` never reads as a changed option.
 *
 * @internal
 */
export const loadGPP: GPPModuleLoader = async () => {
	const mod = await import('@inth/sdk/iab/gpp');
	return { createGPP: mod.createSessionGPP as ConsentRuntimeGPPFactory };
};

/**
 * Whether IAB is configured.
 *
 * @returns `true` when the runtime would mount the TCF addon.
 * @internal
 */
export const isIABConfigured = function isIABConfigured(
	iab: ProviderIABOptions | undefined
): boolean {
	return Boolean(iab) && (iab as { enabled?: boolean }).enabled !== false;
};
