/**
 * Chunk-warming registry for the deferred `ConsentDialog`.
 *
 * Delegates idle/connection policy and page-load waiting to
 * `@inth/sdk/ui/utils/dialog-warming`.
 */

import { createDialogWarmer } from '@inth/sdk/ui/utils/dialog-warming';
import type { DialogPreload } from '@inth/sdk/ui/utils/dialog-warming';

export type { DialogPreload };

const registry = createDialogWarmer({ waitForPriorityImages: true });

/** Register a lazy chunk's import trigger. Returns an unregister fn. */
export const registerDialogChunkWarmer = registry.register;

/**
 * Fire every registered warmer. Warmers share one in-flight import, so
 * repeated calls are cheap, and a call after a failed import retries it.
 */
export const warmDialogChunk = registry.warm;

/**
 * Open an idle-warming gate: the dialog loads in the next idle period after
 * the page's load event, if a gate is still open then.
 *
 * @returns Closes the gate.
 * @internal
 */
export const holdIdleWarmingGate = (): (() => void) =>
	registry.holdIdle('idle');

/**
 * Reset module state between tests.
 *
 * @internal
 */
export const resetDialogChunkWarmingForTests = (): void => {
	registry.reset({ clearWarmers: false });
};
