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
import { runFSM } from '../libs/run-fsm';
import type { FSMRunner } from '../libs/run-fsm';
import { resolveSessionOptOut } from '../session/client-state';
import type { ConsentSession } from '../session/session';
import { getKernelSession } from '../session/session-kernel-bridge';
import { createFSM } from '../vendor/xstate-fsm';
import {
	actions,
	beginAction,
	onSurfaceNavigation,
	showConsentSurface,
} from './rules';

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

type ConfirmationKey = ConsentKernel['events'];

const keyOf = (kernel: ConsentKernel): ConfirmationKey | undefined =>
	kernel?.events;

/**
 * Hook registered by `watchRevocationReload` when the engine watches a kernel.
 * Keeps `revocation-reload` and `storage-keys` out of surface chunks.
 * @internal
 */
export interface OptOutReloadHook {
	clearPending: () => void;
	markPending: () => boolean;
	willReload: (before: ConsentSnapshot, after: ConsentSnapshot) => boolean;
}

const reloadHooks = new WeakMap<ConfirmationKey, Set<OptOutReloadHook>>();

/**
 * Register a revocation-reload hook for `kernel` so `optOutConsentSurface`
 * defers its confirmation view across a reload without importing reload code
 * into surface chunks.
 * @internal
 */
export const registerOptOutReloadHook = function registerOptOutReloadHook(
	kernel: ConsentKernel,
	hook: OptOutReloadHook
): () => void {
	const key = keyOf(kernel);
	if (!key) {
		return () => undefined;
	}
	let hooks = reloadHooks.get(key);
	if (!hooks) {
		hooks = new Set();
		reloadHooks.set(key, hooks);
	}
	hooks.add(hook);
	return () => {
		hooks?.delete(hook);
		if (hooks?.size === 0) {
			reloadHooks.delete(key);
		}
	};
};

const activeReloadHook = function activeReloadHook(
	kernel: ConsentKernel,
	before: ConsentSnapshot,
	after: ConsentSnapshot
): OptOutReloadHook | undefined {
	const key = keyOf(kernel);
	const hooks = key ? reloadHooks.get(key) : undefined;
	if (!hooks) {
		return undefined;
	}
	for (const hook of hooks) {
		if (hook.willReload(before, after)) {
			return hook;
		}
	}
	return undefined;
};

/**
 * Carry a surface's opt-out across the revocation reload it causes: when a
 * reload is due for the move from `before` to `after`, write the
 * post-reload marker, so the next document opens the opt-out confirmation
 * once. A Privacy Choices surface shows that as its dialog with the
 * receipt. The reload itself is not delayed.
 *
 * `optOutConsentSurface` does this for its own one-click opt-out; a
 * surface that records the opt-out through `kernel.commands.optOut` calls
 * this after the command.
 *
 * @returns Whether the marker was written.
 * @internal
 */
export const markOptOutReloadIfDue = function markOptOutReloadIfDue(
	kernel: ConsentKernel,
	before: ConsentSnapshot,
	after: ConsentSnapshot
): boolean {
	return activeReloadHook(kernel, before, after)?.markPending() ?? false;
};

/**
 * Read the currently focused element, descending through open shadow roots
 * so a control inside a shadow root is captured accurately.
 */
export const readFocusedElement =
	function readFocusedElement(): HTMLElement | null {
		if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') {
			return null;
		}
		let active: Element | null = document.activeElement;
		while (active?.shadowRoot?.activeElement) {
			active = active.shadowRoot.activeElement;
		}
		return active instanceof HTMLElement &&
			active !== document.body &&
			active !== document.documentElement
			? active
			: null;
	};

/** Deferred action a confirmation runs when the visitor confirms. @internal */
export type ConfirmationAction = () => Promise<unknown> | unknown;

interface ConfirmationContext {
	/** The element that opened the view, kept after it closes for focus. */
	opener: HTMLElement | null;
	pendingAction: ConfirmationAction | null;
}

type ConfirmationEvent =
	| {
			type: 'open';
			opener: HTMLElement | null;
			pendingAction: ConfirmationAction | null;
	  }
	| { type: 'close' }
	| { type: 'takeOpener' };

const openWith = ({
	event,
}: {
	event: Extract<ConfirmationEvent, { type: 'open' }>;
}): { context: ConfirmationContext; target: 'open' } => ({
	context: { opener: event.opener, pendingAction: event.pendingAction },
	target: 'open',
});

/**
 * One confirmation view of one kernel: `closed`, or `open` with the
 * action to run on confirm. The opener outlives the view, so focus can go
 * back to it once the view closed.
 */
const confirmationMachine = createFSM<
	ConfirmationContext,
	ConfirmationEvent,
	Record<'closed' | 'open', unknown>
>({
	context: { opener: null, pendingAction: null },
	initial: 'closed',
	states: {
		closed: {
			on: { open: openWith, takeOpener: { context: { opener: null } } },
		},
		open: {
			on: {
				close: { context: { pendingAction: null }, target: 'closed' },
				open: openWith,
				takeOpener: { context: { opener: null } },
			},
		},
	},
});

interface ConfirmationEntry {
	hosts: Set<symbol>;
	listeners: Set<() => void>;
	view: FSMRunner<ConfirmationContext, ConfirmationEvent, 'closed' | 'open'>;
}

/** A confirmation registry, keyed by each kernel's `events`. @internal */
export interface ConfirmationStore {
	claimHost: (kernel: ConsentKernel, token: symbol) => () => void;
	/** Closes the view, and returns the action it held, if it was open. */
	close: (kernel: ConsentKernel) => ConfirmationAction | null | undefined;
	/** The hosts in claim order. */
	hosts: (kernel: ConsentKernel) => readonly symbol[];
	isOpen: (kernel: ConsentKernel) => boolean;
	open: (
		kernel: ConsentKernel,
		opener: HTMLElement | null,
		pendingAction?: ConfirmationAction
	) => void;
	subscribe: (kernel: ConsentKernel, listener: () => void) => () => void;
	takeOpener: (kernel: ConsentKernel) => HTMLElement | null;
}

/**
 * Create a confirmation registry that every framework adapter shares.
 *
 * A deferred stand-in kernel takes the engine's `events` when the engine
 * attaches. The open view, its opener and its action move to the new key
 * then, so a confirmation opened before the attach is still open after it.
 *
 * @internal
 */
export const createConfirmationStore =
	function createConfirmationStore(): ConfirmationStore {
		const entries = new WeakMap<ConfirmationKey, ConfirmationEntry>();
		const lastKeys = new WeakMap<ConsentKernel, ConfirmationKey>();

		const entryFor = function entryFor(
			key: ConfirmationKey
		): ConfirmationEntry {
			let entry = entries.get(key);
			if (!entry) {
				entry = {
					hosts: new Set(),
					listeners: new Set(),
					view: runFSM(confirmationMachine),
				};
				entries.set(key, entry);
			}
			return entry;
		};

		const notify = function notify(entry: ConfirmationEntry | undefined): void {
			for (const listener of [...(entry?.listeners ?? [])]) {
				listener();
			}
		};

		const isOpenEntry = (
			entry: ConfirmationEntry | undefined
		): entry is ConfirmationEntry => entry?.view.matches('open') === true;

		const firstHost = (entry: ConfirmationEntry | undefined) =>
			entry?.hosts.values().next().value;

		/**
		 * The key `kernel` reads now. When it changed since the last call,
		 * an open view moves from the old key to the new one.
		 */
		const currentKey = function currentKey(
			kernel: ConsentKernel
		): ConfirmationKey | undefined {
			const key = keyOf(kernel);
			if (!key) {
				return undefined;
			}
			const last = lastKeys.get(kernel);
			lastKeys.set(kernel, key);
			const from = last && last !== key ? entries.get(last) : undefined;
			if (isOpenEntry(from) && !isOpenEntry(entries.get(key))) {
				const { opener, pendingAction } = from.view.getSnapshot().context;
				entryFor(key).view.send({ opener, pendingAction, type: 'open' });
				from.view.send({ type: 'close' });
			}
			return key;
		};

		const entryOf = (kernel: ConsentKernel): ConfirmationEntry | undefined => {
			const key = currentKey(kernel);
			return key ? entries.get(key) : undefined;
		};

		/**
		 * Keeps a listener or host on the entry of the key `kernel` reads:
		 * `join` adds it, `leave` removes it. On a move, `moved` hears
		 * whether the view or its first host changed with the key.
		 */
		const followKey = function followKey(
			kernel: ConsentKernel,
			join: (entry: ConfirmationEntry) => void,
			leave: (entry: ConfirmationEntry | undefined) => void,
			moved?: (changed: boolean) => void
		): () => void {
			let key = currentKey(kernel);
			if (!key) {
				return () => undefined;
			}
			join(entryFor(key));
			const unsubscribe = kernel.subscribe(() => {
				const previous = entries.get(key as ConfirmationKey);
				const wasOpen = isOpenEntry(previous);
				const previousHost = firstHost(previous);
				const next = currentKey(kernel);
				if (!next || next === key) {
					return;
				}
				leave(previous);
				key = next;
				const entry = entryFor(key);
				join(entry);
				moved?.(
					wasOpen !== isOpenEntry(entry) || previousHost !== firstHost(entry)
				);
			});
			return () => {
				unsubscribe();
				leave(entries.get(key as ConfirmationKey));
			};
		};

		return {
			claimHost: (kernel, token) =>
				followKey(
					kernel,
					(entry) => {
						entry.hosts.add(token);
						notify(entry);
					},
					(entry) => {
						if (entry?.hosts.delete(token)) {
							notify(entry);
						}
					}
				),
			close(kernel) {
				const entry = entryOf(kernel);
				if (!entry || !isOpenEntry(entry)) {
					return undefined;
				}
				const { pendingAction } = entry.view.getSnapshot().context;
				entry.view.send({ type: 'close' });
				notify(entry);
				return pendingAction;
			},
			hosts: (kernel) => [...(entryOf(kernel)?.hosts ?? [])],
			isOpen: (kernel) => isOpenEntry(entryOf(kernel)),
			open(kernel, opener, pendingAction) {
				const key = currentKey(kernel);
				if (!key) {
					return;
				}
				const entry = entryFor(key);
				entry.view.send({
					opener,
					pendingAction: pendingAction ?? null,
					type: 'open',
				});
				notify(entry);
			},
			subscribe: (kernel, listener) =>
				followKey(
					kernel,
					(entry) => {
						entry.listeners.add(listener);
					},
					(entry) => {
						entry?.listeners.delete(listener);
					},
					(changed) => {
						if (changed) {
							listener();
						}
					}
				),
			takeOpener(kernel) {
				const entry = entryOf(kernel);
				if (!entry) {
					return null;
				}
				const { opener } = entry.view.getSnapshot().context;
				entry.view.send({ type: 'takeOpener' });
				return opener;
			},
		};
	};

const store = createConfirmationStore();

/** Close the opt-out confirmation view for `kernel`. */
export const closeOptOutConfirmation = function closeOptOutConfirmation(
	kernel: ConsentKernel
): void {
	if (!store.isOpen(kernel)) {
		return;
	}
	// The visitor left the view: a deferred opt-out that settles later must
	// not open it again.
	beginAction(kernel);
	store.close(kernel);
};

/** Open the opt-out confirmation view for `kernel`. */
export const openOptOutConfirmation = function openOptOutConfirmation(
	kernel: ConsentKernel,
	opener?: HTMLElement | null
): void {
	if (!keyOf(kernel)) {
		return;
	}
	onSurfaceNavigation(closeOptOutConfirmation);
	store.open(kernel, opener === undefined ? readFocusedElement() : opener);
};

/** Whether the opt-out confirmation view is currently open for `kernel`. */
export const isOptOutConfirmationOpen = function isOptOutConfirmationOpen(
	kernel: ConsentKernel
): boolean {
	return store.isOpen(kernel);
};

/** Read and clear the element that opened the confirmation view. */
export const takeOptOutConfirmationOpener =
	function takeOptOutConfirmationOpener(
		kernel: ConsentKernel
	): HTMLElement | null {
		return store.takeOpener(kernel);
	};

/** Whether a standalone opt-out confirmation host is mounted for `kernel`. */
export const hasOptOutConfirmationHost = function hasOptOutConfirmationHost(
	kernel: ConsentKernel
): boolean {
	return store.hosts(kernel).length > 0;
};

/** Subscribe to opt-out confirmation state transitions for `kernel`. */
export const subscribeOptOutConfirmation = function subscribeOptOutConfirmation(
	kernel: ConsentKernel,
	listener: () => void
): () => void {
	return store.subscribe(kernel, listener);
};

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
 * Claim the standalone confirmation host for `kernel` so an embedded host
 * (such as inside `ConsentDialog`) stands aside while a standalone
 * `OptOutConfirmation` is mounted.
 */
export const claimOptOutConfirmationHost = function claimOptOutConfirmationHost(
	kernel: ConsentKernel,
	token: symbol
): () => void {
	return store.claimHost(kernel, token);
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
