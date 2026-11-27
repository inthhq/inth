/**
 * Session-native IAB surface save helper.
 *
 * Closes the active IAB surface optimistically on click, awaits
 * `createSessionIAB`'s `save()`, and only restores the surface if saving
 * failed without encoding a TC string (or recorded nothing) and no newer
 * surface navigation occurred.
 *
 * @internal
 */
import type { ConsentKernel, SaveResult } from '@inth/sdk/engine';

const activeTokens = new WeakMap<ConsentKernel, symbol>();

/**
 * Mark any in-flight IAB surface save on `kernel` as superseded by explicit
 * surface navigation (`activeUI.value = ...`), so its completion never
 * reopens a surface the visitor explicitly navigated away from.
 *
 * @internal
 */
export const supersedePendingIABSave = function supersedePendingIABSave(
	kernel: ConsentKernel
): void {
	activeTokens.delete(kernel);
};

const logSaveError = (error: unknown): void => {
	console.error('[inth] Saving the IAB choice failed.', error);
};

export const saveSessionIABSurface = async function saveSessionIABSurface(
	kernel: ConsentKernel,
	readTcString: () => string | null | undefined,
	save: () => Promise<boolean | undefined> | boolean | undefined,
	onError: (error: unknown) => void = logSaveError
): Promise<SaveResult> {
	const before = kernel.getSnapshot();
	const beforeTcString = readTcString() ?? null;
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
	let completed = false;
	if (open) {
		kernel.set.activeUI('none');
	}
	try {
		const outcome = await save();
		completed = outcome !== false;
	} catch (error) {
		failed = true;
		onError(error);
	} finally {
		unsubscribe();
	}
	const afterTcString = readTcString() ?? null;
	const encodedLocally =
		Boolean(afterTcString) && afterTcString !== beforeTcString;
	const recorded =
		encodedLocally || (!failed && completed && Boolean(afterTcString));
	const after = kernel.getSnapshot();
	if (
		open &&
		!recorded &&
		activeTokens.get(kernel) === token &&
		after.activeUI === 'none'
	) {
		kernel.set.activeUI(surface);
	}
	return { ok: recorded && !failed };
};
