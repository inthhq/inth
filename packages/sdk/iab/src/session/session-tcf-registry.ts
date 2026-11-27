/**
 * Shares the live narrowed TC string from `createSessionIAB` with
 * `createSessionGPP` when both run on the same `ConsentSession`.
 */

import type { ConsentSession } from '@inth/sdk-core/session';

interface SessionTCFReader {
	getTcString: () => string;
	isReady: () => boolean;
	subscribe: (listener: () => void) => () => void;
}

const readers = new WeakMap<ConsentSession, SessionTCFReader>();

/** @internal */
export const registerSessionTCFReader = function registerSessionTCFReader(
	session: ConsentSession,
	reader: SessionTCFReader
): () => void {
	readers.set(session, reader);
	return () => {
		if (readers.get(session) === reader) {
			readers.delete(session);
		}
	};
};

/** @internal */
export const getSessionTCFReader = function getSessionTCFReader(
	session: ConsentSession
): SessionTCFReader | null {
	return readers.get(session) ?? null;
};
