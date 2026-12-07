/**
 * One subscription per session, shared by every hook that reads it.
 *
 * The session tells its listeners that something changed, not what; hooks
 * read the slice they render on each change and React drops the ones whose
 * slice is unchanged.
 */

import type { ConsentSession } from './types';

/** A version that moves on every session change. */
export interface SessionStore {
	readonly subscribe: (listener: () => void) => () => void;
	readonly version: () => number;
}

const stores = new WeakMap<ConsentSession, SessionStore>();

/**
 * The shared store for `session`.
 *
 * @param session - The session.
 * @returns Its store; the session is subscribed while anyone listens.
 */
export const sessionStore = function sessionStore(
	session: ConsentSession
): SessionStore {
	const existing = stores.get(session);
	if (existing !== undefined) {
		return existing;
	}
	let version = 0;
	const listeners = new Set<() => void>();
	let stop: (() => void) | null = null;
	const store: SessionStore = {
		subscribe(listener) {
			listeners.add(listener);
			stop ??= session.subscribe(() => {
				version += 1;
				for (const each of [...listeners]) {
					each();
				}
			});
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0 && stop !== null) {
					stop();
					stop = null;
				}
			};
		},
		version: () => version,
	};
	stores.set(session, store);
	return store;
};
