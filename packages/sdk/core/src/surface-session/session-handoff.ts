/**
 * Where a choice an agent prepared on a policies session waits for the
 * person's Save. The consent tools write it; every settings surface on the
 * session stages it in its draft and records its Save as prepared by the
 * agent. Kept apart from the rest of the hand-off, so a surface carries
 * this file alone.
 *
 * @packageDocumentation
 * @internal
 */

import { sharedRegistry } from '../libs/shared-registry';

/**
 * A choice an agent prepared on a policies session: the switches to show,
 * by control id, and what it turns on in plain words.
 *
 * @internal
 */
export interface SessionHandoff {
	readonly draft: ReadonlyMap<string, boolean>;
	readonly need: string;
}

/**
 * The session a hand-off belongs to: the policies session the tools and
 * the settings surfaces share.
 *
 * @internal
 */
export interface SessionHandoffOwner {
	readonly subjectId?: string;
}

/**
 * The prepared choices on policies sessions, keyed by the session, and
 * who follows them: every settings surface built on a session. Shared by
 * every copy of this module.
 */
const sessionHandoffs = sharedRegistry('session-handoff', () => ({
	current: new WeakMap<SessionHandoffOwner, SessionHandoff>(),
	listeners: new Set<(session: SessionHandoffOwner) => void>(),
}));

/**
 * Prepare a choice for the person on `session`'s settings, or end the one
 * prepared (`null`). Settings surfaces stage it in their draft at once.
 *
 * @internal
 */
export const setSessionHandoff = function setSessionHandoff(
	session: SessionHandoffOwner,
	handoff: SessionHandoff | null
): void {
	const had = sessionHandoffs.current.has(session);
	if (handoff === null) {
		if (!had) {
			return;
		}
		sessionHandoffs.current.delete(session);
	} else {
		sessionHandoffs.current.set(session, handoff);
	}
	for (const listener of [...sessionHandoffs.listeners]) {
		listener(session);
	}
};

/**
 * The choice an agent prepared on `session`, or `null`.
 *
 * @internal
 */
export const readSessionHandoff = function readSessionHandoff(
	session: SessionHandoffOwner
): SessionHandoff | null {
	return sessionHandoffs.current.get(session) ?? null;
};

/**
 * Follow prepared choices on every session: `listener` gets the session
 * whose hand-off began or ended.
 *
 * @internal
 */
export const subscribeSessionHandoff = function subscribeSessionHandoff(
	listener: (session: SessionHandoffOwner) => void
): () => void {
	sessionHandoffs.listeners.add(listener);
	return () => {
		sessionHandoffs.listeners.delete(listener);
	};
};

/**
 * Answers the consent tools gave on a policies session, and who follows
 * them: every surface controller on a session. Shared by every copy of this
 * module.
 */
const agentAnswers = sharedRegistry('session-agent-answers', () => ({
	listeners: new Set<(session: SessionHandoffOwner, policy: string) => void>(),
}));

/**
 * Say that the consent tools answered the prompt on `session` under
 * `policy` (the policy hash when the act was made): the banner ends as it
 * does for the person's own save.
 *
 * @internal
 */
export const announceAgentAnswer = function announceAgentAnswer(
	session: SessionHandoffOwner,
	policy: string
): void {
	for (const listener of [...agentAnswers.listeners]) {
		listener(session, policy);
	}
};

/**
 * Follow the answers the consent tools give on every session.
 *
 * @internal
 */
export const subscribeAgentAnswers = function subscribeAgentAnswers(
	listener: (session: SessionHandoffOwner, policy: string) => void
): () => void {
	agentAnswers.listeners.add(listener);
	return () => {
		agentAnswers.listeners.delete(listener);
	};
};
