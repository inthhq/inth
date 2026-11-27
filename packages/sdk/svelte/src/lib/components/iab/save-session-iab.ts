/**
 * Session-aware IAB save helper for Svelte IAB surfaces.
 *
 * Mirrors `packages/sdk/browser/src/create-consent-client-with.ts`: closes the
 * open IAB surface optimistically in the click task, runs the session IAB
 * handle's `save()`, checks the live handle state (`tcString` / `authority`)
 * instead of contract-1 `snapshot.iab?.authority`, and restores the surface
 * only when the save failed or recorded nothing and no newer surface change
 * occurred while the save was in flight.
 *
 * @internal
 */
import type { ConsentKernel, SaveResult } from '@inth/sdk/engine';
import type { ConsentRuntimeIABHandle } from '@inth/sdk/runtime';

const logSaveError = (error: unknown): void => {
	console.error('[inth] Saving the IAB choice failed.', error);
};

const iabSaveRecorded = (
	afterState:
		| { readonly authority?: unknown; readonly tcString?: string | null }
		| null
		| undefined,
	beforeAuthority: unknown
): boolean =>
	afterState?.authority !== beforeAuthority ||
	(typeof afterState?.tcString === 'string' && afterState.tcString.length > 0);

const activeTokens = new WeakMap<ConsentKernel, number>();

export const saveSessionIABSurface = async function saveSessionIABSurface(
	kernel: ConsentKernel,
	handle: ConsentRuntimeIABHandle | null,
	save: () => Promise<void> | void,
	onError: (error: unknown) => void = logSaveError
): Promise<SaveResult> {
	const token = (activeTokens.get(kernel) ?? 0) + 1;
	activeTokens.set(kernel, token);

	const before = kernel.getSnapshot();
	const surface = before.activeUI;
	const wasOpen = surface === 'banner' || surface === 'dialog';
	const beforeAuthority = handle?.getState?.()?.authority;

	if (wasOpen) {
		kernel.set.activeUI('none');
	}

	// Track whether anything reopened or changed the active surface while the
	// save was in flight (for example, reopening a dialog during a slow save
	// or closing a reopened dialog before a deferred GVL load rejects).
	let surfaceChanged = false;
	const unsubscribe = kernel.subscribe((next) => {
		if (next.activeUI !== 'none') {
			surfaceChanged = true;
		}
	});

	let failed = false;
	try {
		await save();
	} catch (error) {
		failed = true;
		onError(error);
	} finally {
		unsubscribe();
	}

	const recorded =
		!failed && iabSaveRecorded(handle?.getState?.(), beforeAuthority);
	if (
		wasOpen &&
		!recorded &&
		!surfaceChanged &&
		activeTokens.get(kernel) === token &&
		kernel.getSnapshot().activeUI === 'none'
	) {
		kernel.set.activeUI(surface);
	}

	return { ok: recorded };
};
