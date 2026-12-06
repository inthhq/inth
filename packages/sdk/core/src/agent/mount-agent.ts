/**
 * Bind the consent tools to a runtime's kernel and register them with the
 * browser. The runtime reaches this through `mount.ts`, which it loads on
 * demand; the script-tag add-on `inth.agent.js` imports it directly.
 *
 * @packageDocumentation
 */

import { WEBMCP_POLL_MS, WEBMCP_WAIT_MS } from '../runtime/agent-use.model';
import { createConsentAgent } from './create-consent-agent';
import { getConsentAgent, setConsentAgent } from './mounted.store';
import type { RuntimeAgentMountOptions } from './types';
import {
	findModelContext,
	isModelContext,
	registerConsentTools,
} from './webmcp';

/**
 * Bind the tools to `options.kernel` for the runtime's lifetime, and
 * register them with the site's own WebMCP registry when `webmcp` is one,
 * or else with WebMCP once the browser offers it, now or within
 * {@link WEBMCP_WAIT_MS}.
 *
 * @returns Unmount: drops the tools and cancels a waiting hand-off.
 */
export const mountConsentAgent = function mountConsentAgent(
	options: RuntimeAgentMountOptions
): () => void {
	const { kernel } = options;
	const agent = createConsentAgent(kernel, options.agent);
	getConsentAgent(kernel)?.dispose();
	setConsentAgent(kernel, agent);
	let unregister: () => void = () => undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const { webmcp } = options.agent;
	if (isModelContext(webmcp)) {
		// The site's own registry is there now: no browser to wait for.
		unregister = registerConsentTools(agent, webmcp);
	} else if (webmcp !== false) {
		const until = Date.now() + WEBMCP_WAIT_MS;
		const look = () => {
			if (findModelContext()) {
				unregister = registerConsentTools(agent);
			} else if (Date.now() < until) {
				timer = setTimeout(look, WEBMCP_POLL_MS);
			}
		};
		look();
	}
	return () => {
		clearTimeout(timer);
		unregister();
		if (getConsentAgent(kernel) === agent) {
			setConsentAgent(kernel, null);
		}
		agent.dispose();
	};
};
