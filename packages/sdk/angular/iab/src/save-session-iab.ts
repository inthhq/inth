/**
 * Session-native IAB surface save helper.
 *
 * Closes the active IAB surface optimistically on click, awaits
 * `createSessionIAB`'s `save()`, and only restores the surface if saving
 * failed or recorded no TC string and no newer surface navigation occurred.
 *
 * @internal
 */
import type { ConsentKernel, SaveResult } from '@inth/sdk/engine';

const activeTokens = new WeakMap<ConsentKernel, symbol>();

const logSaveError = (error: unknown): void => {
	console.error('[inth] Saving the IAB choice failed.', error);
};

export const saveSessionIABSurface = async function saveSessionIABSurface(
	kernel: ConsentKernel,
	readTcString: () => string | null | undefined,
	save: () => Promise<void> | void,
	onError: (error: unknown) => void = logSaveError
): Promise<SaveResult> {
	const before = kernel.getSnapshot();
	const surface = before.activeUI;
	const open = surface === 'banner' || surface === 'dialog';
	const token = Symbol('iab-save');
	activeTokens.set(kernel, token);
	const unsubscribe = kernel.subscribe((snapshot) => {
		if (snapshot.activeUI !== 'none') {
			activeTokens.delete(kernel);
		}
	});
	let failed = false;
	if (open) {
		kernel.set.activeUI('none');
	}
	try {
		await save();
	} catch (error) {
		failed = true;
		onError(error);
	} finally {
		unsubscribe();
	}
	const recorded = !failed && Boolean(readTcString());
	const after = kernel.getSnapshot();
	if (
		open &&
		!recorded &&
		activeTokens.get(kernel) === token &&
		after.activeUI === 'none'
	) {
		kernel.set.activeUI(surface);
	}
	return { ok: recorded };
};
