/**
 * Reload the page after a visitor revokes a permission.
 *
 * Unmounting a script cannot undo code that already ran: listeners, timers,
 * history hooks and widgets stay alive until the page unloads. When an
 * explicit accept, reject, save or one-click opt-out turns off a category or
 * vendor that was effectively granted, the page reloads once every in-flight
 * save, opt-out or lift request settles, or after one second, whichever comes
 * first, so the next document starts with only the permitted code.
 *
 * Expiry, policy changes, privacy signals and backend-synced opt-outs do not
 * reload: they change permissions without a visitor action on this page. An
 * external consent source owns its own decisions, so any withdrawal it
 * reports reloads the same way.
 */
import type {
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	Unsubscribe,
} from '../consent-kernel.model';
import type { InternalKernel } from '../kernel/kernel-internals.model';
import { runFSM } from '../libs/run-fsm';
import { vendorAxisActive } from '../libs/vendors';
import { registerOptOutReloadHook } from '../surface-actions/opt-out-confirmation.store';
import {
	isOptOutReloadSpent,
	releasePendingOptOutConfirmation,
} from '../surface-actions/opt-out-reload';
import {
	clearPendingOptOutConfirmation,
	markPendingOptOutConfirmation,
} from '../surface-actions/opt-out-reload.store';
import { createFSM } from '../vendor/xstate-fsm';
import { evaluateConsent } from './has';

const activeWatchers = new WeakMap<
	ConsentKernel['events'],
	Set<() => boolean>
>();

/** Options for {@link watchRevocationReload}. */
export interface RevocationReloadOptions {
	/** Kernel whose save and opt-out commands are watched. */
	kernel: ConsentKernel;
	/**
	 * Read when a reload is due. Return `false` to skip it.
	 * @default () => true
	 */
	isEnabled?: () => boolean;
	/** Called synchronously before the reload. Read when a reload is due. */
	getOnBeforeReload?: () =>
		| ((payload: { preferences: ConsentState }) => void)
		| undefined;
	/**
	 * Performs the reload.
	 * @default () => window.location.reload()
	 */
	reload?: () => void;
}

const reloadWindow = function reloadWindow(): void {
	window.location.reload();
};

/**
 * Maximum time to wait for in-flight save, opt-out and lift requests before
 * reloading after a permission revocation. Vendor stop calls have already run,
 * the choice and opt-out record are already stored locally, and delivery no
 * longer depends on the wait because requests use `keepalive` and replay from
 * the stored queue.
 */
const REVOCATION_RELOAD_WAIT_CAP_MS = 1000;

/**
 * Longest wait for a local write that holds saves (persistence loading its
 * write code) before reloading anyway. It outlasts persistence's load
 * retries after 1, 4 and 16 seconds, so the page reloads on a stored grant
 * only once they have all failed, and never waits for good.
 */
const REVOCATION_RELOAD_HOLD_CAP_MS = 30_000;

interface ReloadContext {
	/** Save and opt-out commands started and not yet completed. */
	commands: number;
	/** The kernel's opt-out and lift requests in flight. */
	requests: number;
	/** When the wait for in-flight work ends (`Date.now()` time). */
	capAt: number;
	/** When the wait for a local write ends (`Date.now()` time). */
	holdUntil: number;
}

type ReloadEvent =
	| { type: 'started' }
	| { type: 'completed' }
	| { type: 'requests'; inFlight: number }
	| { type: 'revoke'; now: number }
	| { type: 'hold'; now: number }
	| { type: 'released'; now: number }
	| { type: 'reload' }
	| { type: 'cancel' }
	| { type: 'dispose' };

type ReloadState =
	| 'disposed'
	| 'idle'
	| 'reloaded'
	| 'revoked'
	| 'scheduled'
	| 'waitingForCommands'
	| 'waitingOnHold';

interface Args<TType extends ReloadEvent['type']> {
	context: ReloadContext;
	event: Extract<ReloadEvent, { type: TType }>;
}

interface Step {
	context?: Partial<ReloadContext>;
	target?: ReloadState;
}

const started = ({ context }: Args<'started'>): Step => ({
	context: { commands: context.commands + 1 },
});
const completed = ({ context }: Args<'completed'>): Step => ({
	context: { commands: Math.max(0, context.commands - 1) },
});
const requests = ({ event }: Args<'requests'>): Step => ({
	context: { requests: event.inFlight },
});

/** While work is waited for: count it, and reload once nothing is left. */
const settling =
	<TType extends 'completed' | 'requests'>(
		count: (args: Args<TType>) => Step
	) =>
	(args: Args<TType>): Step => {
		const step = count(args);
		const next = { ...args.context, ...step.context };
		return next.commands > 0 || next.requests > 0
			? step
			: { ...step, target: 'scheduled' };
	};

/** No revocation due: count work in flight, and wait for the next one. */
const notDue = {
	on: {
		completed,
		dispose: { target: 'disposed' },
		requests,
		revoke: ({ event }: Args<'revoke'>): Step => ({
			context: { capAt: event.now + REVOCATION_RELOAD_WAIT_CAP_MS },
			target: 'revoked',
		}),
		started,
	},
} as const;

/** How a due reload ends: dropped, run, or left to wait for a local write. */
const ending = {
	cancel: { target: 'idle' },
	dispose: { target: 'disposed' },
	hold: ({ event }: Args<'hold'>): Step => ({
		context: { holdUntil: event.now + REVOCATION_RELOAD_HOLD_CAP_MS },
		target: 'waitingOnHold',
	}),
	// Work that started before this reload, and never completed, no longer
	// delays the next one.
	reload: { context: { commands: 0 }, target: 'reloaded' },
} as const;

/**
 * A revocation reload. `revoked` decides at once whether work is in
 * flight: `waitingForCommands` waits for it up to the 1 s cap, and
 * `scheduled` reloads in the next macrotask. When a local write holds
 * saves, either moves to `waitingOnHold`, bounded by its own cap.
 * `reloaded` is `idle` after a reload ran.
 */
const reloadMachine = createFSM<
	ReloadContext,
	ReloadEvent,
	Record<ReloadState, unknown>
>({
	context: { capAt: 0, commands: 0, holdUntil: 0, requests: 0 },
	initial: 'idle',
	states: {
		disposed: {},
		idle: notDue,
		reloaded: notDue,
		revoked: {
			always: ({ context }) => ({
				target:
					context.commands > 0 || context.requests > 0
						? 'waitingForCommands'
						: 'scheduled',
			}),
		},
		scheduled: { on: { ...ending, completed, requests, started } },
		waitingForCommands: {
			on: {
				...ending,
				completed: settling(completed),
				requests: settling(requests),
				started,
			},
		},
		waitingOnHold: {
			on: {
				cancel: ending.cancel,
				completed,
				dispose: ending.dispose,
				// The write landed: the 1 s cap counts again from here.
				released: ({ event }) => ({
					context: { capAt: event.now + REVOCATION_RELOAD_WAIT_CAP_MS },
					target: 'revoked',
				}),
				reload: ending.reload,
				requests,
				started,
			},
		},
	},
});

const hasRevokedCategory = function hasRevokedCategory(
	before: Readonly<ConsentState>,
	after: Readonly<ConsentState>
): boolean {
	for (const [category, granted] of Object.entries(before)) {
		if (
			category !== 'necessary' &&
			granted &&
			after[category as keyof ConsentState] === false
		) {
			return true;
		}
	}
	return false;
};

/**
 * Whether a permission that was effectively granted before an action is
 * denied after it. Covers categories and, outside IAB, vendor switches.
 * @param before - Snapshot when the command started.
 * @param after - Snapshot the command recorded.
 * @returns `true` when code allowed to run before is no longer allowed.
 */
export const hasRevokedPermission = function hasRevokedPermission(
	before: ConsentSnapshot,
	after: ConsentSnapshot
): boolean {
	if (
		hasRevokedCategory(before.effectivePermissions, after.effectivePermissions)
	) {
		return true;
	}
	if (before.gates && after.gates) {
		for (const [key, gate] of before.gates) {
			if (
				key !== 'purpose:necessary' &&
				gate.open &&
				after.gates.get(key)?.open !== true
			) {
				return true;
			}
		}
	}
	if (!vendorAxisActive(after) || after.vendorChoice === before.vendorChoice) {
		return false;
	}
	const now = Date.now();
	for (const vendor of after.vendors?.declared ?? []) {
		const target = { category: vendor.category, vendor: vendor.id };
		try {
			if (
				evaluateConsent(target, before, now) &&
				!evaluateConsent(target, after, now)
			) {
				return true;
			}
		} catch {
			// An unknown category cannot have been granted before.
		}
	}
	return false;
};

/**
 * Whether {@link watchRevocationReload} is active and enabled for `kernel` in
 * a browser window.
 */
export const isRevocationReloadEnabled = function isRevocationReloadEnabled(
	kernel: ConsentKernel
): boolean {
	if (typeof window === 'undefined' || !kernel) {
		return false;
	}
	const watchers = activeWatchers.get(kernel.events);
	if (!watchers) {
		return false;
	}
	for (const enabled of watchers) {
		if (enabled()) {
			return true;
		}
	}
	return false;
};

/**
 * Whether moving `kernel` from `before` to `after` triggers a revocation
 * reload under an active {@link watchRevocationReload} watcher.
 */
export const willReloadOnRevocation = function willReloadOnRevocation(
	kernel: ConsentKernel,
	before: ConsentSnapshot,
	after: ConsentSnapshot
): boolean {
	return (
		isRevocationReloadEnabled(kernel) && hasRevokedPermission(before, after)
	);
};

/**
 * Reloads the page after an explicit action or an external consent source
 * revokes a granted permission.
 *
 * The reload waits for every in-flight save, opt-out or lift request to
 * complete, up to {@link REVOCATION_RELOAD_WAIT_CAP_MS}, and runs in a later
 * macrotask so stored records and synchronous consent callbacks finish first.
 * A local write that holds saves delays it further, up to
 * {@link REVOCATION_RELOAD_HOLD_CAP_MS}.
 * Framework adapters call this; applications set `reloadOnConsentRevoked`.
 * @returns A disposer that stops watching and cancels a pending reload.
 * @internal
 */
export const watchRevocationReload = function watchRevocationReload({
	kernel,
	isEnabled = () => true,
	getOnBeforeReload,
	reload = reloadWindow,
}: RevocationReloadOptions): Unsubscribe {
	const internal = kernel as Partial<InternalKernel>;
	let commandStartSnapshot: ConsentSnapshot | null = null;

	let watchers = activeWatchers.get(kernel.events);
	if (!watchers) {
		watchers = new Set();
		activeWatchers.set(kernel.events, watchers);
	}
	watchers.add(isEnabled);

	// The opt-out click wrote a marker and skipped its confirmation because a
	// reload was due. When no watcher will reload after all, drop the marker
	// and show the confirmation on this document.
	const cancelDueReload = () => {
		if (!isRevocationReloadEnabled(kernel)) {
			releasePendingOptOutConfirmation(kernel, true);
		}
	};

	const canReload = (): boolean => typeof window !== 'undefined' && isEnabled();

	/**
	 * The due reload, unless a watcher-wide reason drops it. Never reloads
	 * while persistence is still loading its write code and storage holds
	 * the pre-revocation grant, until `REVOCATION_RELOAD_HOLD_CAP_MS` says
	 * the write is not coming (`ignoreHold`).
	 */
	const fireReload = (ignoreHold = false) => {
		if (!canReload()) {
			// oxlint-disable-next-line no-use-before-define -- Mutual callback with the runner.
			runner.send({ type: 'cancel' });
			cancelDueReload();
			return;
		}
		if (!ignoreHold && internal.getSavesHold?.()) {
			// oxlint-disable-next-line no-use-before-define -- Mutual callback with the runner.
			runner.send({ now: Date.now(), type: 'hold' });
			return;
		}
		// oxlint-disable-next-line no-use-before-define -- Mutual callback with the runner.
		runner.send({ type: 'reload' });
		// Here, not on entering `reloaded`: counting work there re-enters it.
		const preferences = kernel.getSnapshot().effectivePermissions;
		getOnBeforeReload?.()?.({ preferences: { ...preferences } });
		reload();
	};

	const runner = runFSM(reloadMachine, {
		scheduled: (_snapshot, scope) => {
			if (!canReload()) {
				runner.send({ type: 'cancel' });
				cancelDueReload();
				return;
			}
			scope.setTimeout(fireReload, 0);
		},
		waitingForCommands: ({ context }, scope) => {
			if (typeof window !== 'undefined') {
				scope.setTimeout(fireReload, Math.max(0, context.capAt - Date.now()));
			}
		},
		waitingOnHold: ({ context }, scope) => {
			scope.setTimeout(
				() => fireReload(true),
				Math.max(0, context.holdUntil - Date.now())
			);
			const hold = internal.getSavesHold?.();
			const run = async () => {
				try {
					await hold;
				} catch {
					// A failed write still ends the wait.
				}
				if (scope.active) {
					runner.send({ now: Date.now(), type: 'released' });
				}
			};
			void run();
		},
	});
	runner.send({
		inFlight: internal.getOptOutRequestsInFlight?.() ?? 0,
		type: 'requests',
	});

	const markRevoked = () => {
		runner.send({ now: Date.now(), type: 'revoke' });
	};

	// A save or opt-out runs synchronously from `started` to its recorded
	// events, so the latest start snapshot is always the recording command's
	// baseline.
	const onCommandStarted = () => {
		runner.send({ type: 'started' });
		commandStartSnapshot = kernel.getSnapshot();
	};

	const onRecorded = ({ snapshot }: { snapshot: ConsentSnapshot }) => {
		if (
			commandStartSnapshot &&
			hasRevokedPermission(commandStartSnapshot, snapshot)
		) {
			markRevoked();
		}
	};

	const onCommandCompleted = () => {
		runner.send({ type: 'completed' });
		if (runner.getSnapshot().context.commands === 0) {
			commandStartSnapshot = null;
		}
	};

	const subscriptions = [
		registerOptOutReloadHook(kernel, {
			clearPending: clearPendingOptOutConfirmation,
			markPending: markPendingOptOutConfirmation,
			willReload: (before, after) => {
				if (
					typeof window === 'undefined' ||
					!isEnabled() ||
					!hasRevokedPermission(before, after)
				) {
					return false;
				}
				if (isOptOutReloadSpent(kernel)) {
					// This tab already reloaded once for an opt-out the page could
					// not keep. Confirm in place and drop the stale marker.
					clearPendingOptOutConfirmation();
					return false;
				}
				return true;
			},
		}),
		kernel.events.on('command:save:started', onCommandStarted),
		kernel.events.on('command:opt-out:started', onCommandStarted),
		kernel.events.on('choice:recorded', onRecorded),
		kernel.events.on('vendors:recorded', onRecorded),
		kernel.events.on('opt-out:recorded', ({ optOut, snapshot }) => {
			// At most one reload per tab for an opt-out the page cannot keep.
			if (optOut.method === 'button' && !isOptOutReloadSpent(kernel)) {
				onRecorded({ snapshot });
			}
		}),
		kernel.events.on('command:save:completed', onCommandCompleted),
		kernel.events.on('command:opt-out:completed', onCommandCompleted),
		...(internal.onOptOutRequestsChange
			? [
					internal.onOptOutRequestsChange((inFlight) => {
						runner.send({ inFlight, type: 'requests' });
					}),
				]
			: []),
		...(internal.onSessionRevocation
			? [
					internal.onSessionRevocation((flushing) => {
						if (!flushing) {
							markRevoked();
							return;
						}
						// Counted before the revocation, so the reload waits for
						// the flush.
						runner.send({ type: 'started' });
						markRevoked();
						void (async () => {
							try {
								await flushing;
							} catch {
								// A failed send still reloads once the refusal is stored.
							} finally {
								runner.send({ type: 'completed' });
							}
						})();
					}),
				]
			: []),
		// An external source has no save commands; its reported decision is
		// the visitor action.
		kernel.events.on('permissions:changed', ({ previous, snapshot }) => {
			if (
				snapshot.externalPermissions &&
				hasRevokedCategory(previous, snapshot.effectivePermissions)
			) {
				markRevoked();
			}
		}),
	];

	return () => {
		const owed = !runner.matches('idle', 'reloaded', 'disposed');
		runner.send({ type: 'dispose' });
		watchers?.delete(isEnabled);
		if (watchers?.size === 0) {
			activeWatchers.delete(kernel.events);
		}
		for (const unsubscribe of subscriptions) {
			unsubscribe();
		}
		// A reload this watcher owed will not happen. Its surface may be gone
		// with it, so only the marker is dropped here.
		if (owed && !isRevocationReloadEnabled(kernel)) {
			releasePendingOptOutConfirmation(kernel, false);
		}
	};
};
