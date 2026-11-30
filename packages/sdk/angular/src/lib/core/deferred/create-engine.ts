/**
 * The consent engine chunk: the policies session runtime `provideInth()` owns,
 * with its session kernel and modules. Loaded lazily by `createDeferredRuntime`.
 *
 * @packageDocumentation
 * @internal
 */

import { createOwnedRuntime } from '../create-owned-runtime';
import type { OwnedSessionRuntime } from '../create-owned-runtime';
import type { InthResolvedOptions } from '../inth-options';

/**
 * Builds the provider's policies session runtime.
 *
 * @param options - The provider's current options.
 * @returns The runtime, not started.
 * @internal
 */
export const createEngine = function createEngine(
	options: InthResolvedOptions
): OwnedSessionRuntime {
	return createOwnedRuntime(options);
};
