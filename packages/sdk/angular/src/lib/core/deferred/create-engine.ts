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
import type { ServerHandoff } from '../session-first-paint';

/**
 * Builds the provider's policies session runtime.
 *
 * @param options - The provider's current options.
 * @param handoff - The server render's `/init` answer, for the session's
 * first `/init`, and its envelope.
 * @returns The runtime, not started.
 * @internal
 */
export const createEngine = function createEngine(
	options: InthResolvedOptions,
	handoff?: ServerHandoff
): OwnedSessionRuntime {
	return createOwnedRuntime(options, handoff);
};
