/**
 * A `mountAgent` that loads the consent tools on demand: only a runtime
 * with `webMCP` on (the default) fetches them, and only when they can be used.
 *
 * @packageDocumentation
 */

import {
	browserOffersWebMCP,
	WEBMCP_POLL_MS,
	WEBMCP_WAIT_MS,
} from './agent-use.model';
import type { ConsentRuntimeModules } from './consent-runtime.model';

/**
 * `mountAgent` for `onDemandRuntimeModules`. Loads the tools only where
 * they can be used: for the site's own assistant, or in a browser that
 * offers WebMCP, now or within {@link WEBMCP_WAIT_MS}.
 */
export const mountAgentOnDemand: NonNullable<
	ConsentRuntimeModules['mountAgent']
> = (options) => {
	let unmount: (() => void) | undefined;
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const mount = async () => {
		try {
			const module = await import('../agent/mount');
			if (!stopped) {
				unmount = module.mountConsentAgent(options);
			}
		} catch {
			// Not mounted: agents fall back to reading the page.
		}
	};
	const until = Date.now() + WEBMCP_WAIT_MS;
	const look = () => {
		if (stopped) {
			return;
		}
		if (browserOffersWebMCP()) {
			void mount();
		} else if (Date.now() < until) {
			timer = setTimeout(look, WEBMCP_POLL_MS);
		}
	};
	look();
	return () => {
		stopped = true;
		clearTimeout(timer);
		unmount?.();
	};
};
