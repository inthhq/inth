/**
 * Loading the deferred consent dialog before its first open.
 *
 * Delegates idle/connection policy and page-load waiting to
 * `@inth/sdk/ui/utils/dialog-warming`.
 */

import {
	createDialogWarmer,
	whenPageIdle,
} from '@inth/sdk/ui/utils/dialog-warming';
import type { DialogPreload } from '@inth/sdk/ui/utils/dialog-warming';

export type { DialogPreload };
export { whenPageIdle };

const registry = createDialogWarmer();

/** Register the import that loads the dialog. */
export const registerDialogWarmer = registry.register;

/** Start loading the dialog now. Repeated calls share one import. */
export const warmDialog = registry.warm;

/**
 * Keep an idle-loading gate open until the returned function is called.
 *
 * @param preload - The provider's `preloadDialog` option.
 * @returns Releases the gate.
 */
export const holdIdleDialogWarming = (
	preload: DialogPreload | undefined
): (() => void) => registry.holdIdle(preload);

/**
 * Reset module state between tests.
 *
 * @internal
 */
export const resetDialogWarmingForTests = (): void => {
	registry.reset({ clearWarmers: true });
};
