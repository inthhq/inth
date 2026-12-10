/**
 * `dist/inth.session.js`: the policies stock UI (`../ui/session-ui.ts`),
 * loaded on demand by `inth.js`, `inth.hosted.js`, and `inth.iab.js`.
 */

import { attachPrivacyChoicesLinks, mountSessionUI } from '../ui/session-ui';
import { version } from '../version';

(window as unknown as Record<string, unknown>).__inthSessionUI = {
	attachPrivacyChoicesLinks,
	mountSessionUI,
	version,
};
