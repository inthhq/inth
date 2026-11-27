import type { ConsentRuntime } from '@inth/sdk/runtime';

/**
 * `close()` for the built-in dialog surfaces.
 *
 * @internal
 */
export const closeDialogSurface = function closeDialogSurface(
	runtime: ConsentRuntime
): void {
	if (runtime.kernel.getSnapshot().activeUI === 'dialog') {
		runtime.kernel.set.activeUI('none');
	}
};
