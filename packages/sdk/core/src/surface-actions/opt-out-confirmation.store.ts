/**
 * Pure opt-out confirmation view store and reload hook registry.
 *
 * Kept separate from `opt-out.ts` so surfaces that only check or subscribe
 * to whether the confirmation view is open do not pull in opt-out policy
 * evaluation (`opt-out-state.model`, `opt-out-rules.model`, `evaluate`).
 */

import type { ConsentKernel, ConsentSnapshot } from '../consent-kernel.model';
import { runFSM } from '../libs/run-fsm';
import type { FSMRunner } from '../libs/run-fsm';
import { sharedRegistry } from '../libs/shared-registry';
import { createFSM } from '../vendor/xstate-fsm';
import { beginAction, onSurfaceNavigation } from './rules';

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

// Shared by every copy of this module (see `libs/shared-registry.ts`).
const reloadHooks = sharedRegistry(
	'opt-out-reload-hooks',
	() => new WeakMap<ConfirmationKey, Set<OptOutReloadHook>>()
);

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

/** @internal */
export const activeReloadHook = function activeReloadHook(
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

const store = sharedRegistry('opt-out-confirmations', createConfirmationStore);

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
