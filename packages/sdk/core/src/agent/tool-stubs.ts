/**
 * Stand-in consent tools: registered with WebMCP while the consent engine
 * is still deferred, so a browser's agent finds the tools at once and a
 * person's page view loads no engine for them. The first call wakes the
 * engine, waits for the real tools it mounts and passes the call on;
 * later calls go straight to them. Every rule is the real tools': the
 * stand-ins only carry their names, descriptions and schemas.
 *
 * Loaded on demand, and only where a browser offers WebMCP.
 *
 * @packageDocumentation
 */

import type { ConsentKernel } from '../consent-kernel.model';
import type { ConsentAgent } from './create-consent-agent';
import { stubbedRegistries, whenConsentAgent } from './mounted.store';
import { consentAgentTools } from './tools';
import { findModelContext, registerToolsWith } from './webmcp';

/** How long a first call waits for the engine and its tools. */
const LOAD_TIMEOUT_MS = 15_000;

/** What {@link mountConsentToolStubs} needs. */
export interface ConsentToolStubOptions {
	/**
	 * Start the deferred engine and resolve with the kernel the tools mount
	 * on, once it attached.
	 */
	readonly wake: () => Promise<ConsentKernel>;
}

/**
 * Register the stand-in tools with the browser's WebMCP. Registers nothing
 * where the browser offers none, or where stand-ins already hold it.
 *
 * @returns Unregister.
 */
export const mountConsentToolStubs = function mountConsentToolStubs(
	options: ConsentToolStubOptions
): () => void {
	const context = findModelContext();
	if (!context || stubbedRegistries.has(context)) {
		return () => undefined;
	}
	stubbedRegistries.add(context);
	let loading: Promise<ConsentAgent> | null = null;
	const load = (): Promise<ConsentAgent> => {
		loading ??= (async () => {
			try {
				const kernel = await options.wake();
				return await whenConsentAgent(kernel, LOAD_TIMEOUT_MS);
			} catch (error) {
				// The next call tries again.
				loading = null;
				throw error;
			}
		})();
		return loading;
	};
	const unregister = registerToolsWith(
		consentAgentTools,
		async (name, input, context_) =>
			(await load()).execute(name, input, context_),
		context
	);
	return () => {
		unregister();
		stubbedRegistries.delete(context);
	};
};
