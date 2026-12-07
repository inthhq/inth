/**
 * Who the consent tools for agents are for, decided without loading them:
 * the site's own assistant, or a browser's agent through WebMCP. Shared by
 * the on-demand mount and the rules that decide when the engine loads.
 *
 * @packageDocumentation
 * @internal
 */

/**
 * How long a page keeps looking for WebMCP a browser or extension installs
 * after the runtime starts, and how often.
 *
 * @internal
 */
export const WEBMCP_WAIT_MS = 5000;
/** @internal */
export const WEBMCP_POLL_MS = 250;

/**
 * Whether this browser offers WebMCP, so a browser's agent can call the
 * tools. `false` on the server.
 *
 * @internal
 */
export const browserOffersWebMCP = function browserOffersWebMCP(): boolean {
	const offers = (host: unknown) =>
		typeof (host as { modelContext?: { registerTool?: unknown } } | undefined)
			?.modelContext?.registerTool === 'function';
	return offers(globalThis.document) || offers(globalThis.navigator);
};
