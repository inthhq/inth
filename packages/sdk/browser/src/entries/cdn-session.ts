/**
 * `dist/inth.session.js`: the contract-2 stock UI (`../ui/session-ui.ts`)
 * as a file of its own, so no contract-1 file carries any of it. It draws
 * the Privacy Choices banner and dialog with the class names and
 * stylesheets of `inth.choices.js` (each container) and its chunk
 * `inth.choices-dialog.js` (the dialog), which it loads beside itself the
 * way `inth.hosted.js` does (`../ui/parts/load-script.ts`), retries
 * included. A page that starts a contract-2 session calls
 * `mountSessionUI` with it.
 */

import { mountSessionUI } from '../ui/session-ui';
import { version } from '../version';

// Where the hosted engine finds it once this file has run.
(window as unknown as Record<string, unknown>).__inthSessionUI = {
	mountSessionUI,
	version,
};
