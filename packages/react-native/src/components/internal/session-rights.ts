/**
 * What the stock surfaces need to render a right link (impl/sdk.md §4.2):
 * whether a signal holds the right, and the two-step lift waiting for its
 * confirmation.
 *
 * The confirmation outlives the sheet that asked for it, as step 1 does in
 * the session: reopening settings within the window shows it again, bound
 * to the same request, and it closes on its own after 15 minutes (§10.7).
 */

import { useEffect, useReducer } from 'react';

import type { ConsentSession } from '../../session/types';

/** How long a lift's first step waits for its second (§3.4 rule 4). */
export const LIFT_WINDOW_MS = 15 * 60 * 1000;

interface SignalEntry {
	readonly right?: string;
	readonly scope?: string;
	readonly liftedAt?: string;
}

/**
 * Whether an active signal (GPC) exercises `right`. Such a right follows
 * the signal and is not lifted from a stock surface.
 *
 * @param session - The session.
 * @param right - The right.
 * @returns `true` while the signal holds it.
 */
export const signalHolds = (session: ConsentSession, right: string): boolean =>
	(session.state.signals as readonly SignalEntry[]).some(
		(signal) =>
			signal.right === right &&
			signal.liftedAt === undefined &&
			signal.scope === 'device'
	);

const started = new WeakMap<ConsentSession, Map<string, number>>();
const listeners = new Set<() => void>();

const notify = (): void => {
	for (const listener of [...listeners]) {
		listener();
	}
};

/** The key of one right of one right-link control. */
export const liftKey = (control: string, right: string): string =>
	`${control}|${right}`;

/**
 * When the lift of `key` took its first step, while the window is open.
 *
 * @param session - The session.
 * @param key - From {@link liftKey}.
 * @param now - The current time, epoch milliseconds.
 * @returns The step's time, or `null` without one in the window.
 */
export const liftStartedAt = function liftStartedAt(
	session: ConsentSession,
	key: string,
	now = Date.now()
): number | null {
	const at = started.get(session)?.get(key);
	return at !== undefined && now - at < LIFT_WINDOW_MS ? at : null;
};

/**
 * Record that a lift took its first step, or forget it.
 *
 * @param session - The session.
 * @param key - From {@link liftKey}.
 * @param at - When, or `null` once confirmed, refused or replaced.
 */
export const setLiftStarted = function setLiftStarted(
	session: ConsentSession,
	key: string,
	at: number | null
): void {
	let map = started.get(session);
	if (map === undefined) {
		map = new Map();
		started.set(session, map);
	}
	if (at === null) {
		map.delete(key);
	} else {
		map.set(key, at);
	}
	notify();
};

/**
 * Rerender when a pending lift starts, ends or runs out of time.
 *
 * @param session - The session.
 */
export const usePendingLifts = function usePendingLifts(
	session: ConsentSession
): void {
	const [, rerender] = useReducer((count: number) => count + 1, 0);
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const schedule = (): void => {
			clearTimeout(timer);
			const now = Date.now();
			const next = Math.min(
				...[...(started.get(session)?.values() ?? [])]
					.map((at) => at + LIFT_WINDOW_MS - now)
					.filter((wait) => wait > 0)
			);
			if (Number.isFinite(next)) {
				timer = setTimeout(() => {
					rerender();
					schedule();
				}, next);
			}
		};
		const listener = (): void => {
			rerender();
			schedule();
		};
		listeners.add(listener);
		schedule();
		return () => {
			listeners.delete(listener);
			clearTimeout(timer);
		};
	}, [session]);
};
