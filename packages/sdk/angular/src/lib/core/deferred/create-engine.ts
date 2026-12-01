/**
 * The consent engine chunk: the policies session runtime `provideInth()` owns,
 * with its session kernel and modules. Loaded lazily by `createDeferredRuntime`.
 *
 * @packageDocumentation
 * @internal
 */

import type { ServerInit } from '@inth/sdk/session';

import { createOwnedRuntime } from '../create-owned-runtime';
import type { OwnedSessionRuntime } from '../create-owned-runtime';
import type { InthResolvedOptions } from '../inth-options';

/**
 * Builds the provider's policies session runtime.
 *
 * @param options - The provider's current options.
 * @param serverInit - The server render's `/init` answer, for the session's
 * first `/init`.
 * @returns The runtime, not started.
 * @internal
 */
export const createEngine = function createEngine(
	options: InthResolvedOptions,
	serverInit?: ServerInit
): OwnedSessionRuntime {
	return createOwnedRuntime(options, serverInit);
};
