/**
 * Bind the consent tools to a runtime's kernel and register them with the
 * browser. The runtime reaches this through `mount.ts`, which it loads on
 * demand; the script-tag add-on `inth.agent.js` imports it directly.
 *
 * @packageDocumentation
 */

import { WEBMCP_POLL_MS, WEBMCP_WAIT_MS } from '../runtime/agent-use.model';
import { createConsentAgent } from './create-consent-agent';
import {
	getConsentAgent,
	setConsentAgent,
	stubbedRegistries,
} from './mounted.store';
import type { RuntimeAgentMountOptions } from './types';
import { findModelContext, registerToolsWith } from './webmcp';

/**
 * Bind the tools to `options.kernel` for the runtime's lifetime, and
 * register them with WebMCP once the browser offers it, now or within
 * {@link WEBMCP_WAIT_MS}, unless stand-in tools already did.
 *
 * @returns Unmount: drops the tools and cancels a waiting hand-off.
 */
export const mountConsentAgent = function mountConsentAgent(
	options: RuntimeAgentMountOptions
): () => void {
	const { kernel } = options;
	const agent = createConsentAgent(kernel);
	getConsentAgent(kernel)?.dispose();
	setConsentAgent(kernel, agent);
	let unregister: () => void = () => undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const until = Date.now() + WEBMCP_WAIT_MS;
	const look = () => {
		const context = findModelContext();
		if (context) {
			// Stand-in tools registered before the engine loaded answer
			// through these; registering them again would name each twice.
			if (!stubbedRegistries.has(context)) {
				unregister = registerToolsWith(agent.tools, agent.execute, context);
			}
		} else if (Date.now() < until) {
			timer = setTimeout(look, WEBMCP_POLL_MS);
		}
	};
	look();
	return () => {
		clearTimeout(timer);
		unregister();
		if (getConsentAgent(kernel) === agent) {
			setConsentAgent(kernel, null);
		}
		agent.dispose();
	};
};
