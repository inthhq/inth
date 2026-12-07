/**
 * The contract-2 session the provider publishes, when the app opted in.
 *
 * Like the client context, it holds the session object, never a view of it:
 * hooks subscribe to the slice they read.
 */

import { createContext } from 'react';

import type { ConsentSession } from '../session/types';

/** The app's contract-2 session, or `null` under contract 1. */
export const ConsentSessionContext = createContext<ConsentSession | null>(null);

const started = new WeakSet<ConsentSession>();

/**
 * Start a session once, however many providers or remounts publish it.
 *
 * @param session - The session to start.
 */
export const startSession = function startSession(
	session: ConsentSession
): void {
	if (started.has(session)) {
		return;
	}
	started.add(session);
	void session.start();
};
