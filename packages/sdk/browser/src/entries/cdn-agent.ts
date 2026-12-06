/**
 * `inth.agent.js`: the consent tools for AI agents. `inth.js` loads it
 * beside itself where the browser offers WebMCP (`data-webmcp="false"`
 * turns that off); a page may also add it as a second tag, and it then
 * registers nothing twice. The client mounts the tools and registers them
 * with the browser's agent through WebMCP once this file arrives.
 *
 * It carries its own copy of the helpers it shares with the consent UI;
 * the state they keep per kernel is shared through a global registry, so
 * both files act on the same surfaces.
 *
 * @packageDocumentation
 */

import { mountConsentAgent } from '@inth/sdk-core/agent';

import type { GlobalApi, QueuedCall } from '../global';
import { GLOBAL_NAME } from '../global-name';

type GlobalWindow = Window & {
	[GLOBAL_NAME]?: GlobalApi | QueuedCall[];
};

const provided = { mountConsentAgent };

const existing = (window as GlobalWindow)[GLOBAL_NAME];
if (existing && !Array.isArray(existing)) {
	if (typeof existing.provideAgent === 'function') {
		existing.provideAgent(provided);
	} else {
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			'@inth/sdk: inth.agent.js needs a newer inth.js. Load both from the same version.'
		);
	}
} else {
	// The main tag has not run yet; it replays this once it installs.
	(window as GlobalWindow)[GLOBAL_NAME] = [
		...(existing ?? []),
		['provideAgent', provided],
	];
}
