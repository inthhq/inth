/**
 * Shared opt-out surface action and confirmation view state.
 *
 * Keeps the focused opt-out confirmation state outside the kernel so every
 * framework adapter can show and dismiss the confirmation view, track its
 * opener for focus restoration, and avoid duplicate hosts without changing
 * `KernelActiveUI`.
 */

import type {
	ConsentKernel,
	ConsentSnapshot,
	OptOutResult,
	SaveUISource,
} from '../consent-kernel.model';
import type { InternalKernel } from '../kernel/kernel-internals.model';
import type { ResolvedOptOutLink } from '../libs/consent-copy';
import {
	EMPTY_OPT_OUT_RECEIPT_DATA,
	resolveOptOutState,
} from '../libs/opt-out-state.model';
import type { OptOutReceiptData } from '../libs/opt-out-state.model';
import { resolveSessionOptOut } from '../session/client-state';
import type { ConsentSession } from '../session/session';
import { getKernelSession } from '../session/session-kernel-bridge';
import {
	activeReloadHook,
	claimOptOutConfirmationHost,
	closeOptOutConfirmation,
	createConfirmationStore,
	hasOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	markOptOutReloadIfDue,
	openOptOutConfirmation,
	readFocusedElement,
	registerOptOutReloadHook,
	subscribeOptOutConfirmation,
	takeOptOutConfirmationOpener,
} from './opt-out-confirmation.store';
import type {
	ConfirmationAction,
	ConfirmationStore,
	OptOutReloadHook,
} from './opt-out-confirmation.store';
import { actions, beginAction, showConsentSurface } from './rules';

export {
	claimOptOutConfirmationHost,
	closeOptOutConfirmation,
	createConfirmationStore,
	hasOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	markOptOutReloadIfDue,
	openOptOutConfirmation,
	readFocusedElement,
	registerOptOutReloadHook,
	subscribeOptOutConfirmation,
	takeOptOutConfirmationOpener,
};
export type { ConfirmationAction, ConfirmationStore, OptOutReloadHook };

const resolveKernelOptOut = (
	kernel: ConsentKernel,
	snapshot: ConsentSnapshot
): { available: boolean; honored: boolean } =>
	snapshot.contract === 2
		? resolveSessionOptOut(
				getKernelSession(kernel) as ConsentSession | null,
				snapshot
			)
		: resolveOptOutState(snapshot);

/** Read the local-only opt-out receipt data held by `kernel`. */
export const getOptOutReceiptData = function getOptOutReceiptData(
	kernel: ConsentKernel
): Readonly<OptOutReceiptData> {
	return (
		(kernel as Partial<InternalKernel>).getOptOutReceiptData?.() ??
		EMPTY_OPT_OUT_RECEIPT_DATA
	);
};

/** Read the immutable revision-0 local opt-out receipt data for SSR hydration. */
export const getServerOptOutReceiptData = function getServerOptOutReceiptData(
	kernel: ConsentKernel
): Readonly<OptOutReceiptData> {
	return (
		(kernel as Partial<InternalKernel>).getServerOptOutReceiptData?.() ??
		EMPTY_OPT_OUT_RECEIPT_DATA
	);
};

/** Subscribe to local opt-out receipt data changes on `kernel` (including stand-in attach). */
export const subscribeOptOutReceiptData = function subscribeOptOutReceiptData(
	kernel: ConsentKernel,
	listener: () => void
): () => void {
	let current = (kernel as Partial<InternalKernel>).onOptOutReceiptDataChange;
	let unsubscribeData = current?.(() => {
		listener();
	});
	const unsubscribeSnapshot = kernel.subscribe(() => {
		const next = (kernel as Partial<InternalKernel>).onOptOutReceiptDataChange;
		if (next !== current) {
			unsubscribeData?.();
			current = next;
			unsubscribeData = current?.(() => {
				listener();
			});
			listener();
		}
	});
	return () => {
		unsubscribeData?.();
		unsubscribeSnapshot();
	};
};

/**
 * Whether a floating trigger or toolbar preferences item acts as an opt-out
 * control for `snapshot`.
 */
export const isOptOutTrigger = function isOptOutTrigger(
	snapshot: Pick<
		ConsentSnapshot,
		'evaluationPolicy' | 'optOut' | 'policyRule' | 'privacySignals'
	>
): boolean {
	return (
		resolveOptOutState(snapshot).available &&
		snapshot.policyRule.rights.includes('opt-out') &&
		snapshot.policyRule.i18n?.messageProfile !== 'preferences'
	);
};

/** Context for {@link optOutConsentSurface}. */
export interface OptOutSurfaceContext {
	actionAt?: number;
	opener?: HTMLElement | null;
	uiSource?: SaveUISource;
}

/**
 * Record an opt-out in one click and open the confirmation view under an
 * opt-out policy. Under any other policy model, open the preference dialog.
 * When an external CMP owns consent, record nothing and ask that provider to
 * open its own preferences; the result is `not-available`.
 *
 * When a revocation reload is due for this opt-out, defers the confirmation
 * view to the next document through `sessionStorage` so it does not flash
 * before the reload. When no reload is due, opens the confirmation view
 * synchronously without waiting on the network.
 */
export const optOutConsentSurface = function optOutConsentSurface(
	kernel: ConsentKernel,
	context?: OptOutSurfaceContext
): Promise<OptOutResult> {
	const opener =
		context?.opener === undefined ? readFocusedElement() : context.opener;
	const before = kernel.getSnapshot();
	if (before.externalPermissions) {
		// An external CMP owns the decision, and the kernel rejects a local
		// opt-out. Ask that provider to open its own preferences instead.
		showConsentSurface(kernel, 'dialog');
		return Promise.resolve({ ok: false, reason: 'not-available' });
	}
	const pending = kernel.commands.optOut({
		actionAt: context?.actionAt,
		uiSource: context?.uiSource ?? before.activeUI,
	});
	if (!resolveKernelOptOut(kernel, before).available) {
		closeOptOutConfirmation(kernel);
		showConsentSurface(kernel, 'dialog');
		return pending;
	}
	if (before.activeUI === 'dialog') {
		showConsentSurface(kernel, 'none');
	}
	const action = beginAction(kernel);
	const after = kernel.getSnapshot();
	const honoredSynchronously = resolveKernelOptOut(kernel, after).honored;
	const syncReloadHook = honoredSynchronously
		? activeReloadHook(kernel, before, after)
		: undefined;
	if (syncReloadHook) {
		syncReloadHook.markPending();
	} else if (honoredSynchronously) {
		openOptOutConfirmation(kernel, opener);
	}
	// Fall back to the preference centre if a custom kernel reports
	// not-available, or handle a deferred stand-in kernel once it settles.
	// oxlint-disable-next-line promise/prefer-await-to-then, promise/prefer-catch -- Synchronous open must not await the network, and callers awaiting optOutConsentSurface observe the opened confirmation immediately.
	return pending.then((result) => {
		if (actions.get(kernel) !== action) {
			return result;
		}
		if (!result.ok && result.reason === 'not-available') {
			syncReloadHook?.clearPending();
			closeOptOutConfirmation(kernel);
			showConsentSurface(kernel, 'dialog');
			return result;
		}
		if (!honoredSynchronously && result.ok) {
			const settled = kernel.getSnapshot();
			if (
				settled.activeUI !== 'dialog' &&
				resolveKernelOptOut(kernel, settled).honored
			) {
				const settledReloadHook = activeReloadHook(kernel, before, settled);
				if (settledReloadHook) {
					settledReloadHook.markPending();
				} else if (!isOptOutConfirmationOpen(kernel)) {
					openOptOutConfirmation(kernel, opener);
				}
			}
		}
		return result;
	});
};

/**
 * Activate an opt-out link, banner link, floating trigger or
 * `data-inth-action="opt-out"` element for its resolved link variant.
 *
 * A `'privacy-choices'` variant opens the preference dialog and records
 * nothing. A `'do-not-sell'` variant records an opt-out in one click through
 * {@link optOutConsentSurface}.
 */
export const activateOptOutLink = function activateOptOutLink(
	kernel: ConsentKernel,
	variant: ResolvedOptOutLink['variant'],
	context?: OptOutSurfaceContext
): Promise<OptOutResult> | undefined {
	if (variant === 'privacy-choices') {
		showConsentSurface(kernel, 'dialog');
		return undefined;
	}
	return optOutConsentSurface(kernel, context);
};
