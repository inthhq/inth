/**
 * Which consent tools the runtime mounted on each kernel. Its own module,
 * outside the on-demand chunk, so `getConsentAgent` from `@inth/sdk/agent`
 * and the chunk the runtime loads read the same registry.
 *
 * @packageDocumentation
 */

import type { ConsentKernel } from '../consent-kernel.model';
import { sharedRegistry } from '../libs/shared-registry';
import type { ConsentAgent } from './create-consent-agent';

// Keyed by the kernel's events, as the surface session is: a deferred
// stand-in kernel takes its engine's events when the engine attaches, so
// both read the same tools. Shared by every copy of this module, such as
// the one `inth.agent.js` carries.
const mounted = sharedRegistry(
	'consent-agents',
	() => new WeakMap<ConsentKernel['events'], ConsentAgent>()
);

/**
 * The tools the runtime mounted on `kernel`, or `null` before they load
 * and after the runtime is disposed. A site's own assistant calls them as
 * a tool call arrives: `getConsentAgent(kernel)?.execute(name, input)`.
 * The runtime mounts them for a site's assistant when `agent` sets
 * `allow`, `webmcp: false` or `webmcp` to the site's own registry;
 * otherwise only in a browser with WebMCP. Server-configured adapters can
 * call `registerConsentTools(createConsentAgent(kernel), registry)`.
 */
export const getConsentAgent = function getConsentAgent(
	kernel: ConsentKernel
): ConsentAgent | null {
	return mounted.get(kernel.events) ?? null;
};

/** Record the tools mounted on `kernel`, or drop them with `null`. */
export const setConsentAgent = function setConsentAgent(
	kernel: ConsentKernel,
	agent: ConsentAgent | null
): void {
	if (agent) {
		mounted.set(kernel.events, agent);
	} else {
		mounted.delete(kernel.events);
	}
};
