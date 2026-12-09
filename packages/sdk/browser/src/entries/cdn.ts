/**
 * `dist/inth.js` and `dist/inth.hosted.js`: the thin hosted one-tag policies
 * boot and first-layer banner client.
 *
 * Installs `window.inth` and initialises from the script tag's `data-*`
 * attributes and queued `config` calls unless `data-manual` is set. Renders
 * standard first-layer choice banners directly from `/v1/consent/init`, and
 * loads `inth.engine.js` (and `inth.session.js` when preferences open) beside
 * itself on demand.
 */

import { installThinHostedGlobal } from '../thin/create-thin-hosted-global';

const own =
	typeof document === 'undefined'
		? null
		: (document.currentScript as HTMLScriptElement | null);

installThinHostedGlobal(own);
