/**
 * Shares the live narrowed TC string from `createSessionIAB` with
 * `createSessionGPP` when both run on the same `ConsentSession`, including
 * across separate script-tag IIFE bundles (`inth.iab.js` + `inth.gpp.js`).
 */

import type { ConsentSession } from '@inth/sdk-core/session';

interface SessionTCFReader {
	getTcString: () => string;
	isReady: () => boolean;
	subscribe: (listener: () => void) => () => void;
}

const READER_SYMBOL = Symbol.for('inth.sessionTcfReader');

type SessionWithReader = ConsentSession & {
	[READER_SYMBOL]?: SessionTCFReader;
};

/** @internal */
export const registerSessionTCFReader = function registerSessionTCFReader(
	session: ConsentSession,
	reader: SessionTCFReader
): () => void {
	const host = session as SessionWithReader;
	host[READER_SYMBOL] = reader;
	return () => {
		if (host[READER_SYMBOL] === reader) {
			Reflect.deleteProperty(host, READER_SYMBOL);
		}
	};
};

/** @internal */
export const getSessionTCFReader = function getSessionTCFReader(
	session: ConsentSession
): SessionTCFReader | null {
	return (session as SessionWithReader)[READER_SYMBOL] ?? null;
};
