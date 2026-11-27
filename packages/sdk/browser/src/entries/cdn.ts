/**
 * `dist/inth.js` and `dist/inth.hosted.js`: the hosted one-tag policies client.
 *
 * Installs `window.inth` and initialises from the script tag's `data-*`
 * attributes and queued `config` calls unless `data-manual` is set. Loads
 * `inth.session.js` beside itself on demand when the page renders UI, so
 * returning visitors who need no UI never download the UI bundle.
 */

import { publishDevToolsLauncher } from '@inth/sdk-ui/utils/devtools-launcher';

import { autoInit, installGlobal } from '../create-global-with';
import { createHostedGlobal } from '../create-hosted-global';
import { createSessionFileLoader } from '../ui/load-session-file';

const own =
	typeof document === 'undefined'
		? null
		: (document.currentScript as HTMLScriptElement | null);

const api = installGlobal(
	createHostedGlobal({
		loadSessionUI: createSessionFileLoader(own),
		pkg: '@inth/sdk',
		publishDevToolsLauncher,
	})
);
autoInit(api);
