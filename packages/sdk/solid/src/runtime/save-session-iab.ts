/**
 * Session-native IAB surface save helper for Solid IAB components.
 * Delegates to `@inth/sdk/session`'s `saveSessionIABSurface`.
 *
 * @internal
 */
import type { ConsentKernel, SaveResult } from '@inth/sdk/engine';
import {
	saveSessionIABSurface as saveSessionIABSurfaceCore,
	supersedePendingIABSave,
} from '@inth/sdk/session';

export { supersedePendingIABSave };

export const saveSessionIABSurface = function saveSessionIABSurface(
	kernel: ConsentKernel,
	readTcString: () => string | null | undefined,
	save: () => Promise<boolean | undefined> | boolean | undefined,
	onError?: (error: unknown) => void
): Promise<SaveResult> {
	return saveSessionIABSurfaceCore({
		getState: () => ({ tcString: readTcString() ?? null }),
		kernel,
		onError,
		save,
	});
};
