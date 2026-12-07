/**
 * Which consent tools the runtime mounted on each kernel. Its own module,
 * outside the on-demand chunk, so the stand-in tools and the chunk the
 * runtime loads read the same registry.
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
 * and after the runtime is disposed.
 *
 * @internal
 */
export const getConsentAgent = function getConsentAgent(
	kernel: ConsentKernel
): ConsentAgent | null {
	return mounted.get(kernel.events) ?? null;
};

/** Who waits for tools to mount, shared by every copy of this module. */
const arrivals = sharedRegistry('consent-agent-arrivals', () => ({
	listeners: new Set<() => void>(),
}));

/** Record the tools mounted on `kernel`, or drop them with `null`. */
export const setConsentAgent = function setConsentAgent(
	kernel: ConsentKernel,
	agent: ConsentAgent | null
): void {
	if (agent) {
		mounted.set(kernel.events, agent);
		for (const listener of [...arrivals.listeners]) {
			listener();
		}
	} else {
		mounted.delete(kernel.events);
	}
};

/**
 * The tools mounted on `kernel`, once they are: they mount as the engine
 * starts. Rejects after `timeoutMs`.
 *
 * @internal
 */
export const whenConsentAgent = function whenConsentAgent(
	kernel: ConsentKernel,
	timeoutMs: number
): Promise<ConsentAgent> {
	const now = getConsentAgent(kernel);
	if (now) {
		return Promise.resolve(now);
	}
	return new Promise((resolve, reject) => {
		const waiting = {
			check: () => {
				const agent = getConsentAgent(kernel);
				if (agent) {
					clearTimeout(waiting.timer);
					arrivals.listeners.delete(waiting.check);
					resolve(agent);
				}
			},
			timer: setTimeout(() => {
				arrivals.listeners.delete(waiting.check);
				reject(new Error('The consent tools did not load.'));
			}, timeoutMs),
		};
		arrivals.listeners.add(waiting.check);
	});
};

/** A WebMCP registry: the browser's, or the site's own. */
export interface StubbedRegistry {
	readonly registerTool: unknown;
}

/**
 * Registries the stand-in tools hold: the mounted tools answer through them
 * and register nothing of their own there. Shared by every copy.
 *
 * @internal
 */
export const stubbedRegistries = sharedRegistry(
	'consent-tool-stubs',
	() => new WeakSet<StubbedRegistry>()
);
