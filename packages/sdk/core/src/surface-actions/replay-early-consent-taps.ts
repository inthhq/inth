/**
 * Banner taps made before the page's JavaScript runs.
 *
 * A server-rendered banner paints long before its framework hydrates. On a
 * slow phone that gap lasts seconds, and a tap in it lands on a plain
 * `<button>` with no handler: the banner stays and nothing is saved.
 *
 * The banner renders `EARLY_CONSENT_TAP_SCRIPT` ahead of its markup. The
 * script listens for clicks on the stock banner's actions, records each one
 * with the time it happened, and hides the banner on accept, reject or
 * dismiss so the tap shows an effect. It stops the event there, so a
 * framework that hydrates later never sees the same click a second time.
 *
 * When the hydrated banner mounts, it calls {@link replayEarlyConsentTaps}.
 * That stops the script, waits for the runtime and the policy, and records
 * the visitor's choice at the time they tapped. A tap on a
 * banner for another model or prompt than the one that resolves is
 * dropped, and the banner shows again. So is a tap whose policy failed, or
 * whose runtime did not start in time: once the banner shows again, the
 * visitor answers it anew.
 */

import type {
	ConsentKernel,
	ConsentSnapshot,
	SaveUISource,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import {
	EARLY_TAP_ROOT,
	EARLY_TAP_STYLE_ID,
	EARLY_TAPS_WINDOW_KEY,
} from '../libs/page-globals';
import type {
	EarlyConsentTap,
	EarlyConsentTapQueue,
} from '../libs/page-globals';
import { runFSM } from '../libs/run-fsm';
import type { StateScope } from '../libs/run-fsm';
import { createFSM } from '../vendor/xstate-fsm';
import { contractTwoTap } from './contract-two-tap';
import { optOutConsentSurface } from './opt-out';
import { showConsentSurface } from './rules';
import { saveConsentSurface } from './save-consent-surface';

/** How long a closed banner may take to leave the DOM before it shows. */
const LEAVE_TIMEOUT_MS = 3000;

/**
 * How long the tapped banner stays hidden for a runtime that has not
 * started. The adapter starts it in the same effect pass that mounts the
 * banner, so this is the same bound a closed banner gets to leave: past
 * it, the banner shows again rather than stay hidden for a runtime that
 * may never start.
 */
const START_TIMEOUT_MS = LEAVE_TIMEOUT_MS;

/**
 * The tap to replay: the last accept, reject or dismiss, which is what the
 * visitor last decided, else the last customize.
 */
const pickTap = (
	taps: readonly EarlyConsentTap[]
): EarlyConsentTap | undefined =>
	taps.findLast((tap) => tap.action !== 'customize') ?? taps.at(-1);

/**
 * Whether the resolved policy is still the kind the visitor saw. The
 * banner's markup names its model and prompt; a tap on an opt-in choice
 * banner says nothing about an opt-out notice that replaced it. Adapters
 * write the rule's model or the effective one, so either matches.
 */
const stillApplies = (
	tap: EarlyConsentTap,
	snapshot: ConsentSnapshot
): boolean =>
	snapshot.contract === 2
		? contractTwoTap(tap, snapshot)
		: snapshot.resolution.status === 'matched' &&
			!snapshot.externalPermissions &&
			snapshot.model !== 'iab' &&
			(tap.model === null ||
				tap.model === snapshot.policyRule.model ||
				tap.model === snapshot.model) &&
			(tap.prompt === null || tap.prompt === snapshot.policyRule.prompt);

/** Show the banner again: drop the style the tap added. */
const unhide = (view: Window): void => {
	view.document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
};

/**
 * Keep the banner hidden until the framework removed the markup the visitor
 * tapped, so an exit animation does not flash it back. A banner the policy
 * still owes, or one that never leaves, shows again.
 */
const unhideWhenGone = (kernel: ConsentKernel, view: Window): void => {
	const roots = [...view.document.querySelectorAll(EARLY_TAP_ROOT)];
	const deadline = Date.now() + LEAVE_TIMEOUT_MS;
	const check = () => {
		if (
			kernel.getSnapshot().activeUI === 'banner' ||
			roots.every((root) => !root.isConnected) ||
			Date.now() > deadline
		) {
			unhide(view);
			return;
		}
		view.requestAnimationFrame(check);
	};
	view.requestAnimationFrame(check);
};

const apply = (
	kernel: ConsentKernel,
	tap: EarlyConsentTap,
	view: Window,
	options: EarlyConsentTapReplayOptions
): void => {
	if (!stillApplies(tap, kernel.getSnapshot())) {
		unhide(view);
		return;
	}
	if (options.act) {
		options.act(tap);
		if (tap.action === 'customize') {
			unhide(view);
		} else {
			unhideWhenGone(kernel, view);
		}
		return;
	}
	if (tap.action === 'customize') {
		showConsentSurface(kernel, 'dialog');
		unhide(view);
		return;
	}
	if (tap.action === 'opt-out') {
		void optOutConsentSurface(kernel, {
			actionAt: tap.at,
			uiSource: options.uiSource ?? 'banner',
		});
		unhideWhenGone(kernel, view);
		return;
	}
	if (tap.action === 'dismiss') {
		void kernel.commands.dismissNotice({ actionAt: tap.at });
	} else {
		void saveConsentSurface(kernel, () =>
			kernel.commands.save(tap.action === 'accept' ? 'all' : 'none', {
				actionAt: tap.at,
				categories: options.categories?.(),
				uiSource: options.uiSource ?? 'banner',
			})
		);
	}
	unhideWhenGone(kernel, view);
};

/** What {@link replayEarlyConsentTaps} needs from the adapter. @internal */
export interface EarlyConsentTapReplayOptions {
	/**
	 * Whether the runtime has started: stored records are hydrated and any
	 * prefetch adopted. The choice waits for it, so it is the newest record
	 * and persistence writes it.
	 */
	started: () => boolean;
	/**
	 * The categories the stock banner displays, read when the choice is
	 * recorded. Omit for the whole choice scope.
	 */
	categories?: () => readonly AllConsentNames[] | undefined;
	/**
	 * The window the banner was rendered into, where the script ran.
	 * Defaults to `window`; a tree rendered into another frame passes its
	 * own.
	 */
	view?: Window | null;
	/**
	 * The UI recorded with the choice, as the banner's own buttons record
	 * it. Defaults to `banner`.
	 */
	uiSource?: SaveUISource;
	/**
	 * Record the tap through the banner's own handler for its action, in
	 * place of the stock surface actions: the Privacy Choices banner
	 * commits through its own plan and expands its options in place. Called
	 * once, when the stock actions would run.
	 */
	act?: (tap: EarlyConsentTap) => void;
}

/**
 * One replay of the early taps.
 *
 * - `capturing`: the inline script holds the taps.
 * - `claimed`: the replay took them and waits for the runtime to start.
 *   Bounded by {@link START_TIMEOUT_MS}.
 * - `waiting`: the runtime started; the tap waits for the policy.
 * - `applied`: the tap was recorded, or dropped for another policy.
 * - `released`: the banner shows again and the tap is dropped: there was
 *   none, the policy failed, or the runtime did not start in time.
 *
 * A banner that unmounts while the tap waits hands it back (`capturing`),
 * so the next banner that mounts records it.
 */
const replayMachine = createFSM<
	Record<string, never>,
	| { type: 'claim'; tapped: boolean }
	| { type: 'started' }
	| { type: 'resolved' }
	| { type: 'release' }
	| { type: 'handBack' },
	Record<'applied' | 'capturing' | 'claimed' | 'released' | 'waiting', unknown>
>({
	context: {},
	initial: 'capturing',
	states: {
		applied: {},
		capturing: {
			on: {
				claim: ({ event }) => ({
					target: event.tapped ? 'claimed' : 'released',
				}),
			},
		},
		claimed: {
			on: {
				handBack: { target: 'capturing' },
				release: { target: 'released' },
				started: { target: 'waiting' },
			},
		},
		released: {},
		waiting: {
			on: {
				handBack: { target: 'capturing' },
				release: { target: 'released' },
				resolved: { target: 'applied' },
			},
		},
	},
});

/**
 * Take over from `EARLY_CONSENT_TAP_SCRIPT`: stop capturing clicks and
 * record the tap the visitor made before the page hydrated.
 *
 * The stock banner calls it when it mounts in the browser, which is when
 * its own handlers take over. Changing the banner from then on no longer
 * races hydration.
 *
 * The choice is recorded once the runtime has started and the policy has
 * resolved, at the time of the tap, through the same surface actions a
 * hydrated banner uses. A policy that failed to resolve, or resolved to
 * another model or prompt than the banner showed, drops the tap and shows
 * the banner again, and so does a runtime that has not started within
 * {@link START_TIMEOUT_MS}. Without a script on the page, or after the
 * taps were recorded, it does nothing.
 *
 * @param kernel - The runtime's kernel.
 * @param options - Whether the runtime started, and the displayed
 * categories.
 * @returns Cleanup for an unmounting banner. A tap still waiting goes back
 * to the queue, so the next banner that mounts records it.
 * @internal
 */
export const replayEarlyConsentTaps = (
	kernel: ConsentKernel,
	options: EarlyConsentTapReplayOptions
): (() => void) => {
	const view = options.view ?? window;
	const host = view as unknown as Record<string, EarlyConsentTapQueue>;
	const queue = host[EARLY_TAPS_WINDOW_KEY];
	// Claimed: the script stops, and a script that somehow runs again sees
	// the key and installs nothing.
	host[EARLY_TAPS_WINDOW_KEY] = {};
	queue?.stop?.();
	const taps = queue?.taps ?? [];
	const tap = pickTap(taps);
	/**
	 * Runs `check` now and after every commit and `init:applied` until the
	 * state ends. Adopting a prefetch emits `init:applied`, and a resolved
	 * `/v1/consent/init` commits a snapshot. The later checks run outside
	 * the commit or event that announced them.
	 */
	const watch = (scope: StateScope, check: () => void) => {
		const recheck = () => {
			queueMicrotask(() => {
				if (scope.active) {
					check();
				}
			});
		};
		scope.onExit(kernel.subscribe(recheck));
		scope.onExit(kernel.events.on('init:applied', recheck));
		check();
	};
	const replay = runFSM(replayMachine, {
		applied: () => {
			if (tap) {
				apply(kernel, tap, view, options);
			}
		},
		claimed: (_snapshot, scope) => {
			scope.setTimeout(() => {
				replay.send({ type: 'release' });
			}, START_TIMEOUT_MS);
			watch(scope, () => {
				if (options.started()) {
					replay.send({ type: 'started' });
				}
			});
		},
		released: () => {
			unhide(view);
		},
		waiting: (_snapshot, scope) => {
			watch(scope, () => {
				const snapshot = kernel.getSnapshot();
				if (snapshot.resolution.status === 'failed') {
					// A failed init shows no banner either way, and the banner
					// shows again, so the visitor answers anew.
					replay.send({ type: 'release' });
				} else if (
					!snapshot.policyPending &&
					snapshot.userConsentPending !== true &&
					!snapshot.experimentPending
				) {
					replay.send({ type: 'resolved' });
				}
			});
		},
	});
	replay.send({ tapped: tap !== undefined, type: 'claim' });
	return () => {
		if (replay.matches('claimed', 'waiting')) {
			replay.send({ type: 'handBack' });
			host[EARLY_TAPS_WINDOW_KEY] = { taps };
		}
	};
};
