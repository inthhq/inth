/**
 * Shared optimistic-close and revert-if-unrecorded helper for policies-session
 * IAB TCF surface saves across `@inth/sdk-browser`, `@inth/react`, `@inth/vue`,
 * and `@inth/svelte`.
 *
 * Closes the active IAB surface optimistically on user click, awaits the
 * session IAB handle's `save()`, checks whether a new authority or TC string
 * (or session revision/pending transition) was recorded, and restores the
 * previous surface only if nothing was recorded and the visitor did not
 * navigate to another surface in the meantime.
 *
 * @packageDocumentation
 */

import type {
	ConsentKernel,
	ConsentSnapshot,
	KernelActiveUI,
	KernelIABState,
	SaveResult,
} from '../consent-kernel.model';

/** Minimal IAB state read before and after saving. */
export interface SessionIABSaveState {
	readonly authority?: unknown;
	readonly tcString?: string | null;
}

/** Snapshot of IAB + session identity captured before running `save()`. */
export interface SessionIABSaveBefore {
	readonly authority?: unknown;
	readonly pending?: number | undefined;
	readonly revision?: string | undefined;
	readonly tcString?: string | null | undefined;
}

/** Options for {@link saveSessionIABSurface}. */
export interface SaveSessionIABSurfaceOptions {
	readonly kernel: ConsentKernel;
	readonly getState: () =>
		| Readonly<KernelIABState>
		| SessionIABSaveState
		| null
		| undefined;
	readonly save: () => Promise<boolean | undefined> | boolean | undefined;
	/** Optional pre-save fallback authority / tcString when `getState()` is null. */
	readonly fallbackBefore?: SessionIABSaveState;
	/** Override how the surface closes optimistically (defaults to `kernel.set.activeUI('none')`). */
	readonly closeSurface?: () => void;
	/** Override how the surface restores on failure (defaults to `kernel.set.activeUI(surface)`). */
	readonly restoreSurface?: (surface: KernelActiveUI) => void;
	/** Called when `save()` throws. Defaults to logging to `console.error`. */
	readonly onError?: (error: unknown) => void;
	/** Optional guard checked before restoring (for example, disposal checks). */
	readonly shouldRestore?: () => boolean;
}

const activeTokens = new WeakMap<ConsentKernel, symbol>();

/**
 * Mark any in-flight IAB surface save on `kernel` as superseded by explicit
 * surface navigation so its completion never reopens a dismissed surface.
 */
export const supersedePendingIABSave = function supersedePendingIABSave(
	kernel: ConsentKernel
): symbol {
	const token = Symbol('iab-save');
	activeTokens.set(kernel, token);
	return token;
};

/**
 * Whether an IAB save recorded a decision on the live handle or session.
 */
export const iabSaveRecorded = function iabSaveRecorded(
	before: SessionIABSaveBefore,
	afterSnapshot: ConsentSnapshot,
	afterState: SessionIABSaveState | null | undefined
): boolean {
	if (afterState?.authority !== before.authority) {
		return true;
	}
	if (
		typeof afterState?.tcString === 'string' &&
		afterState.tcString.length > 0 &&
		(afterState.tcString !== before.tcString ||
			afterSnapshot.session?.revision !== before.revision ||
			afterSnapshot.session?.pending !== before.pending ||
			afterSnapshot.firstLayer === 'none')
	) {
		return true;
	}
	return false;
};

const logSaveError = (error: unknown): void => {
	// oxlint-disable-next-line no-console -- Surface save diagnostic.
	console.error('[inth] Saving the IAB choice failed.', error);
};

/**
 * Run an IAB surface save with optimistic close and safe restore on failure.
 */
// oxlint-disable-next-line complexity -- Coordinates optimistic close, navigation tracking, and safe restore.
export const saveSessionIABSurface = async function saveSessionIABSurface(
	options: SaveSessionIABSurfaceOptions
): Promise<SaveResult> {
	const {
		closeSurface,
		fallbackBefore,
		getState,
		kernel,
		onError = logSaveError,
		restoreSurface,
		save,
		shouldRestore,
	} = options;
	const token = supersedePendingIABSave(kernel);
	const beforeSnapshot = kernel.getSnapshot();
	const surface = beforeSnapshot.activeUI;
	const wasOpen = surface === 'banner' || surface === 'dialog';
	const beforeState = getState();
	const before: SessionIABSaveBefore = {
		authority: beforeState?.authority ?? fallbackBefore?.authority,
		pending: beforeSnapshot.session?.pending,
		revision: beforeSnapshot.session?.revision,
		tcString: beforeState?.tcString ?? fallbackBefore?.tcString,
	};

	if (wasOpen) {
		if (closeSurface) {
			closeSurface();
		} else {
			kernel.set.activeUI('none');
		}
	}

	let navigatedAway = false;
	const unsubscribe = kernel.subscribe((next) => {
		if (next.activeUI !== 'none') {
			navigatedAway = true;
		}
	});

	let failed = false;
	let completed = false;
	try {
		const outcome = await save();
		completed = outcome !== false;
	} catch (error) {
		failed = true;
		onError(error);
	} finally {
		unsubscribe();
	}

	const afterSnapshot = kernel.getSnapshot();
	const afterState = getState();
	const encodedLocally =
		typeof afterState?.tcString === 'string' &&
		afterState.tcString.length > 0 &&
		afterState.tcString !== (before.tcString ?? null);
	const recorded =
		encodedLocally ||
		(!failed &&
			completed &&
			iabSaveRecorded(before, afterSnapshot, afterState));

	if (
		wasOpen &&
		!recorded &&
		!navigatedAway &&
		activeTokens.get(kernel) === token &&
		afterSnapshot.activeUI === 'none' &&
		(shouldRestore ? shouldRestore() : true)
	) {
		if (restoreSurface) {
			restoreSurface(surface);
		} else {
			kernel.set.activeUI(surface);
		}
	}

	return { ok: recorded && !failed };
};
