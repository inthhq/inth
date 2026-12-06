/**
 * Shared two-step opt-in confirmation state and surface actions.
 *
 * California regulations state: "Requests to opt-in to sale or sharing of
 * personal information and requests to opt-in to the use and disclosure of
 * sensitive personal information shall use a two-step opt-in process whereby
 * the consumer shall first, clearly request to opt-in and then second,
 * separately confirm their choice to opt-in." (11 CCR §7028(a)).
 *
 * Keeps the pending confirmation state outside the kernel so every framework
 * adapter renders one shared modal dialog, tracks its opener for focus
 * restoration, and avoids duplicate hosts without changing `KernelActiveUI`.
 */

import type {
	ConsentKernel,
	OptInResult,
	SaveInput,
	SaveResult,
	SaveUISource,
} from '../consent-kernel.model';
import {
	optOutLiftBlocker,
	saveWouldLiftOptOut,
} from '../consent-record/opt-out-rules.model';
import type { AllConsentNames } from '../consent/consent-types';
import { sharedRegistry } from '../libs/shared-registry';
import {
	createConfirmationStore,
	readFocusedElement,
} from './opt-out-confirmation.store';
import type { ConfirmationAction } from './opt-out-confirmation.store';
import { onSurfaceNavigation } from './rules';
import { saveConsentSurface } from './save-consent-surface';

/** Deferred opt-in or lifting save executed when the visitor confirms. */
export type OptInPendingAction = ConfirmationAction;

// Shared by every copy of this module (see `libs/shared-registry.ts`).
const store = sharedRegistry('opt-in-confirmations', createConfirmationStore);

/** Cancel and close the opt-in confirmation dialog without running its action. */
export const closeOptInConfirmation = function closeOptInConfirmation(
	kernel: ConsentKernel
): void {
	store.close(kernel);
};

/** Open the opt-in confirmation dialog with a deferred action to run on confirm. */
export const openOptInConfirmation = function openOptInConfirmation(
	kernel: ConsentKernel,
	pendingAction: OptInPendingAction,
	opener?: HTMLElement | null
): void {
	if (!kernel?.events) {
		return;
	}
	onSurfaceNavigation(closeOptInConfirmation);
	store.open(
		kernel,
		opener === undefined ? readFocusedElement() : opener,
		pendingAction
	);
};

/** Confirm the pending opt-in action, closing the dialog before running it. */
export const confirmOptInConfirmation = async function confirmOptInConfirmation(
	kernel: ConsentKernel
): Promise<unknown> {
	const action = store.close(kernel);
	if (!action) {
		return undefined;
	}
	return await action();
};

/** Whether the opt-in confirmation dialog is currently open for `kernel`. */
export const isOptInConfirmationOpen = function isOptInConfirmationOpen(
	kernel: ConsentKernel
): boolean {
	return store.isOpen(kernel);
};

/** Read and clear the element that opened the opt-in confirmation dialog. */
export const takeOptInConfirmationOpener = function takeOptInConfirmationOpener(
	kernel: ConsentKernel
): HTMLElement | null {
	return store.takeOpener(kernel);
};

/**
 * Claim a host slot for the opt-in confirmation dialog. Only the first active
 * host renders it so mounted surfaces never duplicate the modal.
 */
export const claimOptInConfirmationHost = function claimOptInConfirmationHost(
	kernel: ConsentKernel,
	token: symbol
): () => void {
	return store.claimHost(kernel, token);
};

/** Whether `token` is the active host that should render the opt-in confirmation dialog. */
export const isActiveOptInConfirmationHost =
	function isActiveOptInConfirmationHost(
		kernel: ConsentKernel,
		token: symbol
	): boolean {
		return store.hosts(kernel)[0] === token;
	};

/** Subscribe to opt-in confirmation state transitions for `kernel`. */
export const subscribeOptInConfirmation = function subscribeOptInConfirmation(
	kernel: ConsentKernel,
	listener: () => void
): () => void {
	return store.subscribe(kernel, listener);
};

/** Context for {@link optInConsentSurface}. */
export interface OptInSurfaceContext {
	opener?: HTMLElement | null;
	uiSource?: SaveUISource;
}

/**
 * Start a two-step opt-in from the sale-and-sharing block under an opt-out
 * policy. Opens the confirmation dialog with `commands.optIn()` as its pending
 * action. Does nothing when not opted out, outside an opt-out policy, or while
 * Global Privacy Control blocks the lift.
 */
export const optInConsentSurface = function optInConsentSurface(
	kernel: ConsentKernel,
	context?: OptInSurfaceContext
): void {
	const snapshot = kernel.getSnapshot();
	if (snapshot.evaluationPolicy.model !== 'opt-out') {
		return;
	}
	const blocker = optOutLiftBlocker(snapshot);
	if (blocker === 'not-opted-out' || blocker === 'gpc-active') {
		return;
	}
	const uiSource = context?.uiSource ?? snapshot.activeUI;
	openOptInConfirmation(
		kernel,
		(): Promise<OptInResult> => kernel.commands.optIn({ uiSource }),
		context?.opener
	);
};

/** Options for {@link saveConsentSurfaceWithOptInCheck}. */
export interface SaveWithOptInCheckOptions {
	categories?: readonly AllConsentNames[];
	canClose?: () => boolean;
}

/**
 * Run a category save from a consent surface, deferring it into the two-step
 * opt-in confirmation dialog when it would lift a held opt-out under an
 * opt-out policy.
 */
export const saveConsentSurfaceWithOptInCheck = (
	kernel: ConsentKernel,
	input: SaveInput,
	save: () => Promise<SaveResult>,
	options?: SaveWithOptInCheckOptions
): Promise<SaveResult> => {
	if (saveWouldLiftOptOut(kernel.getSnapshot(), input, options?.categories)) {
		openOptInConfirmation(kernel, () =>
			saveConsentSurface(kernel, save, options?.canClose)
		);
		return Promise.resolve({ ok: false });
	}
	return saveConsentSurface(kernel, save, options?.canClose);
};
