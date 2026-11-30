import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	closeOptOutConfirmation,
	showConsentSurface,
} from '@inth/sdk/surface-actions';

/**
 * `close()` for the built-in dialog surfaces.
 *
 * @internal
 */
export const closeDialogSurface = function closeDialogSurface(
	runtime: ConsentRuntime
): void {
	closeOptOutConfirmation(runtime.kernel);
	if (runtime.kernel.getSnapshot().activeUI === 'dialog') {
		showConsentSurface(runtime.kernel, 'none');
	}
};
