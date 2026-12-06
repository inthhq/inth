/**
 * The hand-off: a grant an agent prepared that only the person can make.
 *
 * The agent never records it. The tools open the preference dialog and
 * stage the grant in every draft the dialog attaches: the dialog shows the
 * staged values and the person presses Save, which records the choice as
 * theirs with `preparedBy: 'agent'`. It ends when the person saves, the
 * dialog closes or reopens, the visitor answers with a blanket choice, or
 * the agent cancels it.
 *
 * Only this module, loaded with the tools, writes the hand-off. The
 * surfaces read it through `surface-session/handoff-slot`, so a page
 * without the tools carries none of this.
 *
 * @packageDocumentation
 */

import type { ConsentKernel, Unsubscribe } from '../consent-kernel.model';
import { sharedRegistry } from '../libs/shared-registry';
import type { PreferenceDraft } from '../preference-draft';
import {
	handoffSlot,
	readSurfaceHandoff,
} from '../surface-session/handoff-slot';
import { getSurfaceSession } from '../surface-session/session';
import type { SurfaceSession } from '../surface-session/session';
import type { SurfaceHandoff } from '../surface-session/surface-session-state.model';

/** A grant waiting for the person. */
export type ConsentHandoff = SurfaceHandoff;

interface Follower {
	readonly drafts: Set<PreferenceDraft>;
	readonly listeners: Set<() => void>;
	readonly waiters: Set<() => void>;
}

// Shared by every copy of this module, and keyed by the surface session,
// as the slot is.
const followers = sharedRegistry(
	'consent-handoff-followers',
	() => new WeakMap<SurfaceSession, Follower>()
);

/**
 * Stage `handoff` in `draft`, while `owns()`: a draft subscriber can end
 * or replace the hand-off between two edits, and then it stops. Each edit
 * first brings the draft up to date, which tells its subscribers, so the
 * check comes after that and right before the edit lands.
 *
 * @returns Whether it still owns the drafts.
 */
const stage = function stage(
	draft: PreferenceDraft,
	handoff: ConsentHandoff,
	owns: () => boolean
): boolean {
	const edits = [
		() => draft.update(handoff.categories),
		...Object.entries(handoff.vendors).map(
			([vendor, granted]) =>
				() =>
					draft.setVendor(vendor, granted)
		),
	];
	for (const edit of edits) {
		draft.getState();
		if (!owns()) {
			return false;
		}
		edit();
	}
	return owns();
};

const notify = function notify(follower: Follower): void {
	for (const listener of [...follower.listeners]) {
		listener();
	}
};

/**
 * End the hand-off, dropping what it staged. `later` tells its
 * subscribers in a microtask, for an end found while reading the session,
 * which React does while rendering.
 */
const end = function end(
	session: SurfaceSession,
	follower: Follower,
	later = false
): void {
	const entry = handoffSlot.current.get(session);
	if (!entry) {
		return;
	}
	// A draft still holding the staged values while the others reset,
	// saved from one of their subscribers, still records them as prepared:
	// the hand-off reads as current until every draft has let go of it.
	const ending = { ...entry, token: session.getState().token };
	handoffSlot.current.set(session, ending);
	for (const draft of follower.drafts) {
		// A subscriber staged a new hand-off: that one stays, as staged.
		if (handoffSlot.current.get(session) !== ending) {
			break;
		}
		draft.reset();
	}
	if (handoffSlot.current.get(session) === ending) {
		handoffSlot.current.delete(session);
	}
	if (later) {
		queueMicrotask(() => notify(follower));
	} else {
		notify(follower);
	}
};

/**
 * Follow `kernel`'s dialog drafts and surface, once per kernel: stage a
 * waiting hand-off in each draft a dialog attaches, and end it when the
 * surface it was shown on is left, reopened or committed.
 */
const follow = function follow(session: SurfaceSession): Follower {
	const known = followers.get(session);
	if (known) {
		return known;
	}
	const follower: Follower = {
		drafts: new Set(),
		listeners: new Set(),
		waiters: new Set(),
	};
	followers.set(session, follower);
	handoffSlot.end ??= (kernel) => {
		const target = getSurfaceSession(kernel);
		const own = followers.get(target);
		if (own) {
			end(target, own);
		}
	};
	session.watchDrafts((draft) => {
		follower.drafts.add(draft);
		for (const wake of [...follower.waiters]) {
			wake();
		}
		const entry = handoffSlot.current.get(session);
		const handoff = readSurfaceHandoff(session.kernel);
		if (entry && handoff) {
			stage(draft, handoff, () => handoffSlot.current.get(session) === entry);
		}
		return () => {
			follower.drafts.delete(draft);
		};
	});
	// Before any subscriber hears of it, so none sees the hand-off gone
	// while a draft still holds what it staged.
	session.onLeave(() => {
		end(session, follower, true);
	});
	return follower;
};

/** The hand-off waiting on `kernel`, or `null`. */
export const getConsentHandoff = function getConsentHandoff(
	kernel: ConsentKernel
): ConsentHandoff | null {
	return readSurfaceHandoff(kernel);
};

/**
 * Stage a hand-off in the open dialog, or end one with `null`. Ignored
 * unless the dialog is open: open it first.
 */
export const setConsentHandoff = function setConsentHandoff(
	kernel: ConsentKernel,
	value: ConsentHandoff | null
): void {
	const session = getSurfaceSession(kernel);
	const follower = follow(session);
	if (value === null) {
		end(session, follower);
		return;
	}
	const state = session.getState();
	if (state.surface !== 'dialog') {
		return;
	}
	const replacing = handoffSlot.current.has(session);
	const entry = { handoff: value, token: state.token };
	handoffSlot.current.set(session, entry);
	if (replacing) {
		// Drop what the last one staged first: the person never saw it
		// alone, and a Save must not carry it along with this one.
		for (const draft of follower.drafts) {
			// A subscriber staged a newer one: it owns the drafts now.
			if (handoffSlot.current.get(session) !== entry) {
				return;
			}
			draft.reset();
		}
		if (handoffSlot.current.get(session) !== entry) {
			return;
		}
	}
	const owns = () => handoffSlot.current.get(session) === entry;
	for (const draft of follower.drafts) {
		if (!stage(draft, value, owns)) {
			return;
		}
	}
	notify(follower);
};

/** Call `listener` when the hand-off on `kernel` starts or ends. */
export const subscribeConsentHandoff = function subscribeConsentHandoff(
	kernel: ConsentKernel,
	listener: () => void
): Unsubscribe {
	const { listeners } = follow(getSurfaceSession(kernel));
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/**
 * Resolve `true` once a surface shows a draft (a dialog attached one), or
 * `false` after `timeoutMs`. A headless page never attaches one.
 */
export const whenDraftShown = function whenDraftShown(
	kernel: ConsentKernel,
	timeoutMs: number
): Promise<boolean> {
	const follower = follow(getSurfaceSession(kernel));
	if (follower.drafts.size > 0) {
		return Promise.resolve(true);
	}
	return new Promise<boolean>((resolve) => {
		const timer: { id?: ReturnType<typeof setTimeout> } = {};
		const wake = () => {
			clearTimeout(timer.id);
			follower.waiters.delete(wake);
			resolve(true);
		};
		timer.id = setTimeout(() => {
			follower.waiters.delete(wake);
			resolve(false);
		}, timeoutMs);
		follower.waiters.add(wake);
	});
};
