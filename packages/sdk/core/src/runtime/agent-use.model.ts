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
 * Whether the site uses the tools itself, for its own assistant: through
 * `allow`, or with WebMCP off. Those need the tools on every page view.
 *
 * @param agent - The `agent` option.
 * @internal
 */
export const siteUsesAgent = function siteUsesAgent(agent: unknown): boolean {
	const options = agent as { allow?: unknown; webmcp?: unknown } | null;
	return (
		typeof options === 'object' &&
		options !== null &&
		(options.webmcp === false || options.allow !== undefined)
	);
};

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

/**
 * Whether `agent` hands the tools to the site's own WebMCP registry. They
 * mount on every page view, but need the engine no sooner than WebMCP.
 *
 * @internal
 */
export const siteRegistersAgent = function siteRegistersAgent(
	agent: unknown
): boolean {
	const webmcp = (agent as { webmcp?: { registerTool?: unknown } } | null)
		?.webmcp;
	return typeof webmcp?.registerTool === 'function';
};

/**
 * Whether to mount the tools now: the site uses them itself or registers
 * them with its own WebMCP, or the browser has an agent that can. A
 * visitor's ordinary browser loads none otherwise.
 *
 * @internal
 */
export const agentWanted = function agentWanted(agent: unknown): boolean {
	return (
		Boolean(agent) &&
		(siteUsesAgent(agent) || siteRegistersAgent(agent) || browserOffersWebMCP())
	);
};
