/**
 * A `mountAgent` that loads the consent tools on demand: only a runtime
 * whose options set `agent` fetches them, and only when they can be used.
 *
 * @packageDocumentation
 */

import { agentWanted, WEBMCP_POLL_MS, WEBMCP_WAIT_MS } from './agent-use.model';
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
		if (agentWanted(options.agent)) {
			void mount();
		} else if (options.agent && Date.now() < until) {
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
