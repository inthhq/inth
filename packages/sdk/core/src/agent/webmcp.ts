/**
 * Register the consent tools with the browser's agent through WebMCP, where
 * the browser has it, or with a site's own WebMCP registry or polyfill, and
 * do nothing where there is neither.
 *
 * WebMCP is early: browsers expose it as `document.modelContext` or
 * `navigator.modelContext`, and its registration returns a promise, a
 * handle with `unregister()`, or nothing. Every difference is handled here,
 * so the rest of the tools never see it.
 *
 * @packageDocumentation
 */

import type { ConsentAgent } from './create-consent-agent';
import type { ConsentToolDefinition } from './tools';

/**
 * One tool as it is registered: its definition and how to call it. The
 * second argument is the WebMCP draft's client, or a call's options; only
 * its `signal` is read. It resolves with the consent tool's own result, as
 * the draft's `Promise<any>` allows: a registry that requires an MCP
 * `CallToolResult` envelope has to wrap it.
 */
export interface ConsentWebMCPTool extends ConsentToolDefinition {
	readonly execute: (input: unknown, client?: unknown) => Promise<unknown>;
}

/**
 * Where tools register: a browser's `modelContext`, or a site's own
 * WebMCP registry or polyfill with the same `registerTool`. It must undo a
 * registration when the `signal` aborts, or return a handle with
 * `unregister()`, directly or through a promise.
 */
export interface ConsentModelContext {
	registerTool: (
		tool: ConsentWebMCPTool,
		options?: { signal?: AbortSignal }
	) => unknown;
}

/** Whether `value` has a `registerTool` to register the tools with. */
export const isModelContext = (value: unknown): value is ConsentModelContext =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as { registerTool?: unknown }).registerTool === 'function';

/** The browser's WebMCP context, or `undefined`. */
export const findModelContext = function findModelContext():
	| ConsentModelContext
	| undefined {
	const fromDocument = (
		globalThis.document as { modelContext?: unknown } | undefined
	)?.modelContext;
	if (isModelContext(fromDocument)) {
		return fromDocument;
	}
	const fromNavigator = (
		globalThis.navigator as { modelContext?: unknown } | undefined
	)?.modelContext;
	return isModelContext(fromNavigator) ? fromNavigator : undefined;
};

/** A registration's own way to undo it, when it returns one. */
const unregisterOf = function unregisterOf(
	registration: unknown
): (() => void) | undefined {
	const unregister = (registration as { unregister?: unknown } | null)
		?.unregister;
	return typeof unregister === 'function'
		? () => {
				unregister.call(registration);
			}
		: undefined;
};

/**
 * Take the handle a registration resolves with, and swallow a refusal
 * reported late, as {@link registerConsentTools} does at once.
 */
const settle = async function settle(
	registration: Promise<unknown>,
	adopt: (unregister: () => void) => void
) {
	try {
		const unregister = unregisterOf(await registration);
		if (unregister) {
			adopt(unregister);
		}
	} catch {
		// Turned off by a permissions policy, or the name was taken.
	}
};

/** Run `unregister`, which may throw when the tool is already gone. */
const undoOne = function undoOne(unregister: () => void): void {
	try {
		unregister();
	} catch {
		// Already gone.
	}
};

/**
 * Register `agent`'s three tools with the browser, or with a site's own
 * WebMCP registry. A call through either counts as a browser agent's: the
 * site's `allow` is never asked, so a grant goes to the person.
 *
 * @param agent - The tools, from `createConsentAgent`.
 * @param context - Where to register. Defaults to the browser's WebMCP.
 * @returns Unregister them. A no-op where there is nowhere to register.
 */
export const registerConsentTools = function registerConsentTools(
	agent: ConsentAgent,
	context: ConsentModelContext | undefined = findModelContext()
): () => void {
	if (!context) {
		return () => undefined;
	}
	const controller = new AbortController();
	const undo: (() => void)[] = [];
	// A handle that resolves after unregistering is undone at once.
	const adopt = (unregister: () => void) => {
		if (controller.signal.aborted) {
			undoOne(unregister);
		} else {
			undo.push(unregister);
		}
	};
	for (const tool of agent.tools) {
		let registration: unknown;
		try {
			registration = context.registerTool(
				{
					...tool,
					// The browser's agent never gets the site's `allow`; a
					// cancelled call stops a step waiting on the person.
					execute: (input: unknown, client?: unknown) =>
						agent.execute(tool.name, input ?? {}, {
							fromBrowser: true,
							signal: (client as { signal?: AbortSignal } | undefined)?.signal,
						}),
				},
				{ signal: controller.signal }
			);
		} catch {
			// A permissions policy that turns WebMCP off, or a name another
			// script took: the page keeps working without the tool.
			continue;
		}
		// Any thenable: a registry in another realm, such as an iframe,
		// returns a promise this realm's `Promise` does not recognize.
		if (
			typeof (registration as { then?: unknown } | null)?.then === 'function'
		) {
			void settle(Promise.resolve(registration), adopt);
			continue;
		}
		const unregister = unregisterOf(registration);
		if (unregister) {
			undo.push(unregister);
		}
	}
	return () => {
		controller.abort();
		for (const unregister of undo.splice(0)) {
			undoOne(unregister);
		}
	};
};
