/**
 * `dist/inth.session.js`: the contract-2 stock UI (`../ui/session-ui.ts`)
 * as a file of its own, so `inth.js` and `inth.hosted.js` carry none of it.
 * The hosted engine loads it only after `/init` answers contract 2 and
 * calls `mountSessionUI` with the negotiated session; until then a page
 * can load it and call it itself.
 */

import { mountSessionUI } from '../ui/session-ui';
import { version } from '../version';

// Where the hosted engine finds it once this file has run.
(window as unknown as Record<string, unknown>).__inthSessionUI = {
	mountSessionUI,
	version,
};
