/**
 * Consent tools for AI agents, the same in every framework: with `webMCP`
 * on (the default), the adapter's runtime registers the three tools with the browser
 * (WebMCP); a refusal answers the opt-in banner in one call and is the
 * agent's; a grant goes to the person; and unmounting unregisters them.
 *
 * Each adapter supplies `mount`, which starts its own runtime or provider
 * the way a site does, under `testing()` for Germany (an opt-in banner).
 */

import { conformanceTest, waitForCondition } from './helpers';
import type { SuiteApi } from './helpers';

interface RegisteredTool {
	readonly name: string;
	execute: (input: unknown) => Promise<unknown>;
}

/** A browser with WebMCP, as far as the tools use it. */
export const installModelContext = function installModelContext(): {
	readonly tools: Map<string, RegisteredTool>;
	remove: () => void;
} {
	const tools = new Map<string, RegisteredTool>();
	Object.defineProperty(document, 'modelContext', {
		configurable: true,
		value: {
			registerTool(tool: RegisteredTool, options?: { signal?: AbortSignal }) {
				tools.set(tool.name, tool);
				options?.signal?.addEventListener('abort', () => {
					tools.delete(tool.name);
				});
				return Promise.resolve();
			},
		},
	});
	return {
		remove: () => {
			Reflect.deleteProperty(document, 'modelContext');
		},
		tools,
	};
};

/** Start the adapter with this `webMCP` option; resolves once it started. */
export type AgentMount = (
	agent: unknown
) => Promise<{ unmount: () => unknown }>;

const call = async function call(
	tools: Map<string, RegisteredTool>,
	name: string,
	input: unknown
): Promise<Record<string, unknown>> {
	const tool = tools.get(name);
	if (!tool) {
		throw new Error(`${name} was not registered`);
	}
	return (await tool.execute(input)) as Record<string, unknown>;
};

export const runAgentConformance = function runAgentConformance(
	framework: string,
	mount: AgentMount,
	api: SuiteApi
): void {
	const registered = (tools: Map<string, RegisteredTool>) =>
		waitForCondition(() => tools.has('consent_act'), 4000);

	api.describe(`[${framework}] consent tools for agents`, () => {
		conformanceTest(
			api,
			'registers the tools, and one refusal answers the banner as the agent',
			async () => {
				const context = installModelContext();
				const mounted = await mount(true);
				try {
					api.expect(await registered(context.tools)).toBe(true);
					api
						// oxlint-disable-next-line unicorn/no-array-sort -- A copy; adapters' TypeScript targets predate toSorted.
						.expect([...context.tools.keys()].sort())
						.toEqual(['consent_act', 'consent_query', 'consent_snapshot']);
					const before = await call(context.tools, 'consent_snapshot', {});
					api.expect(before.ask).toBe('choice');
					const result = await call(context.tools, 'consent_act', {
						steps: [{ action: 'refuse' }],
					});
					api.expect(result.ok).toBe(true);
					api.expect(result.recorded).toBe(true);
					const after = await call(context.tools, 'consent_snapshot', {});
					api.expect(after.ask).toBe(undefined);
				} finally {
					await mounted.unmount();
					context.remove();
				}
			}
		);

		conformanceTest(
			api,
			'hands a grant to the person instead of recording it',
			async () => {
				const context = installModelContext();
				const mounted = await mount(true);
				try {
					await registered(context.tools);
					const result = await call(context.tools, 'consent_act', {
						steps: [{ action: 'set', args: ['analytics', true] }],
					});
					api.expect(result.ok).toBe(false);
					api.expect(result.handedOff).toBe(true);
					api.expect(typeof result.needsPerson).toBe('string');
				} finally {
					await mounted.unmount();
					context.remove();
				}
			}
		);

		conformanceTest(
			api,
			'unregisters the tools when it unmounts, and registers none with webMCP: false',
			async () => {
				const context = installModelContext();
				const mounted = await mount(true);
				try {
					await registered(context.tools);
				} finally {
					await mounted.unmount();
				}
				api.expect(context.tools.size).toBe(0);
				const without = await mount(false);
				try {
					await new Promise((resolve) => {
						setTimeout(resolve, 300);
					});
					api.expect(context.tools.size).toBe(0);
				} finally {
					await without.unmount();
					context.remove();
				}
			}
		);
	});
};

/** A deferred mount: the engine waits for the first interaction. */
export type DeferredAgentMount = (agent: unknown) => Promise<{
	/** Whether the consent engine loaded. */
	engineLoaded: () => boolean;
	unmount: () => unknown;
}>;

/**
 * The consent tools with the engine deferred: with WebMCP present the tools
 * register before anything loads the engine, and the first call starts it;
 * without WebMCP nothing registers and the engine keeps waiting.
 */
export const runDeferredAgentConformance = function runDeferredAgentConformance(
	framework: string,
	mount: DeferredAgentMount,
	api: SuiteApi
): void {
	api.describe(`[${framework}] consent tools with the engine deferred`, () => {
		conformanceTest(
			api,
			'register before the engine loads; the first refusal loads it, is the agent’s and answers the banner',
			async () => {
				const context = installModelContext();
				// On by default: the option is not set.
				const mounted = await mount(undefined);
				try {
					api
						.expect(
							await waitForCondition(() => context.tools.size === 3, 4000)
						)
						.toBe(true);
					api.expect(mounted.engineLoaded()).toBe(false);
					const result = await call(context.tools, 'consent_act', {
						steps: [{ action: 'refuse' }],
					});
					api.expect(result.ok).toBe(true);
					api.expect(result.recorded).toBe(true);
					api.expect(mounted.engineLoaded()).toBe(true);
					const after = await call(context.tools, 'consent_snapshot', {});
					api.expect(after.ask).toBe(undefined);
					// The engine's own tools answer through these: none twice.
					api.expect(context.tools.size).toBe(3);
				} finally {
					await mounted.unmount();
					context.remove();
				}
				api.expect(context.tools.size).toBe(0);
			}
		);

		conformanceTest(
			api,
			'register nothing without WebMCP, and leave the engine waiting',
			async () => {
				const mounted = await mount(undefined);
				try {
					await new Promise((resolve) => {
						setTimeout(resolve, 300);
					});
					api.expect(mounted.engineLoaded()).toBe(false);
				} finally {
					await mounted.unmount();
				}
			}
		);

		conformanceTest(
			api,
			'register nothing with webMCP: false, even where the browser offers WebMCP',
			async () => {
				const context = installModelContext();
				const mounted = await mount(false);
				try {
					await new Promise((resolve) => {
						setTimeout(resolve, 300);
					});
					api.expect(context.tools.size).toBe(0);
					api.expect(mounted.engineLoaded()).toBe(false);
				} finally {
					await mounted.unmount();
					context.remove();
				}
			}
		);
	});
};
