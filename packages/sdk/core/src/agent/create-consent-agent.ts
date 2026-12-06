/**
 * Bind the consent tools to one kernel.
 *
 * @packageDocumentation
 */

import type { ConsentKernel, Unsubscribe } from '../consent-kernel.model';
import { sharedRegistry } from '../libs/shared-registry';
import { getKernelSession } from '../session/session-kernel-bridge';
import { setSessionHandoff } from '../surface-session/session-handoff';
import { runConsentSteps } from './act';
import { getConsentHandoff, setConsentHandoff } from './handoff.store';
import { installPartialSaveRules } from './partial-save';
import { queryConsentVendors } from './query.model';
import {
	isSessionKernel,
	querySessionVendors,
	runSessionSteps,
	sessionAgentState,
} from './session-agent';
import { buildAgentState } from './snapshot.model';
import { consentAgentTools } from './tools';
import type { ConsentToolDefinition, ConsentToolName } from './tools';
import type {
	ConsentAgentActInput,
	ConsentAgentActResult,
	ConsentAgentOptions,
	ConsentAgentQueryInput,
	ConsentAgentQueryResult,
	ConsentAgentState,
} from './types';

/** How a tool call arrived. */
export interface ConsentToolCallContext {
	/** Stops a step waiting on the person, as a cancelled tool call does. */
	readonly signal?: AbortSignal;
	/**
	 * The call came from the browser's agent (WebMCP), not the site's own
	 * assistant: the site's `allow` never applies, so grants always go to
	 * the dialog.
	 */
	readonly fromBrowser?: boolean;
}

/** The consent tools bound to one kernel. */
export interface ConsentAgent {
	/** The three tools as JSON Schema. */
	readonly tools: readonly ConsentToolDefinition[];
	/** `consent_snapshot`. */
	snapshot: () => ConsentAgentState;
	/**
	 * `consent_act`. Calls run one at a time, in the order made. `signal`
	 * stops a step waiting on the person.
	 */
	act: (
		input: ConsentAgentActInput,
		context?: ConsentToolCallContext
	) => Promise<ConsentAgentActResult>;
	/** `consent_query`. */
	query: (input?: ConsentAgentQueryInput) => ConsentAgentQueryResult;
	/** Run a tool by name, as a model's tool call arrives. */
	execute: (
		name: ConsentToolName | string,
		input?: unknown,
		context?: ConsentToolCallContext
	) => Promise<
		ConsentAgentState | ConsentAgentActResult | ConsentAgentQueryResult
	>;
	/** Stop following the kernel and cancel a waiting hand-off. */
	dispose: () => void;
}

/**
 * End the hand-off once the person answers: they saved a choice of their
 * own, or the dialog closed.
 */
const followHandoff = function followHandoff(
	kernel: ConsentKernel
): Unsubscribe {
	// The session ends it when the dialog closes or commits. A save that
	// keeps the dialog open, such as a US dialog's switches, a vendor-only
	// save or a confirmed opt back in, ends it here.
	const end = () => {
		if (getConsentHandoff(kernel)) {
			setConsentHandoff(kernel, null);
		}
	};
	const stops = [
		kernel.events.on('choice:recorded', (event) => {
			if (event.actor === undefined) {
				end();
			}
		}),
		kernel.events.on('vendors:recorded', end),
		kernel.events.on('opt-out:recorded', (event) => {
			if (event.actor === undefined) {
				end();
			}
		}),
		kernel.events.on('opt-out:lifted', end),
	];
	return () => {
		for (const stop of stops) {
			stop();
		}
	};
};

// Calls waiting their turn on each kernel, shared by every copy of this
// module (see `libs/shared-registry.ts`).
const queues = sharedRegistry(
	'consent-agent-queues',
	() => new WeakMap<ConsentKernel['events'], Promise<unknown>>()
);

/** A signal that aborts when either does. Older browsers lack `AbortSignal.any`. */
const eitherSignal = function eitherSignal(
	first: AbortSignal | undefined,
	second: AbortSignal
): AbortSignal {
	if (!first) {
		return second;
	}
	const controller = new AbortController();
	const abort = () => controller.abort();
	for (const signal of [first, second]) {
		if (signal.aborted) {
			abort();
		}
		signal.addEventListener('abort', abort, { once: true });
	}
	return controller.signal;
};

/**
 * Bind the consent tools to `kernel`.
 *
 * @param kernel - The runtime's kernel, or its stand-in before the engine loads.
 * @param options - The site's `allow` callback, its timeout, and `later`.
 */
export const createConsentAgent = function createConsentAgent(
	kernel: ConsentKernel,
	options: ConsentAgentOptions = {}
): ConsentAgent {
	installPartialSaveRules();
	const stopFollowing = followHandoff(kernel);
	// Aborts every step still waiting on the person when the tools go away.
	const lifetime = new AbortController();

	// A policies session (every hosted, manifest and testing project) runs
	// the session tools; the contract-1 kernel keeps its own.
	const snapshot = () =>
		isSessionKernel(kernel)
			? sessionAgentState(kernel, options)
			: buildAgentState(
					kernel.getSnapshot(),
					options,
					getConsentHandoff(kernel)
				);

	// One call at a time: a step waiting on the person blocks later calls,
	// so an agent cannot answer its own request.
	const act = (
		input: ConsentAgentActInput,
		context: ConsentToolCallContext = {}
	) => {
		// One queue per kernel, shared by every set of tools on it: two
		// callers never interleave, so one cannot approve over the other.
		const previous = queues.get(kernel.events) ?? Promise.resolve();
		const signal = eitherSignal(context.signal, lifetime.signal);
		const run = (async () => {
			await previous;
			const runContext = { signal, trusted: context.fromBrowser !== true };
			return isSessionKernel(kernel)
				? runSessionSteps(kernel, options, input, runContext)
				: runConsentSteps(kernel, options, input, runContext);
		})();
		queues.set(
			kernel.events,
			(async () => {
				try {
					await run;
				} catch {
					// The caller sees the failure; the next call still runs.
				}
			})()
		);
		return run;
	};

	const query = (input?: ConsentAgentQueryInput) =>
		isSessionKernel(kernel)
			? querySessionVendors(kernel, input)
			: queryConsentVendors(kernel.getSnapshot(), input);

	const execute: ConsentAgent['execute'] = (name, input, context) => {
		switch (name) {
			case 'consent_snapshot': {
				return Promise.resolve(snapshot());
			}
			case 'consent_act': {
				return act(input as ConsentAgentActInput, context);
			}
			case 'consent_query': {
				return Promise.resolve(query(input as ConsentAgentQueryInput));
			}
			default: {
				return Promise.reject(
					new Error(
						`No consent tool "${name}". Tools: ${consentAgentTools.map((tool) => tool.name).join(', ')}.`
					)
				);
			}
		}
	};

	return {
		act,
		dispose() {
			lifetime.abort();
			stopFollowing();
			setConsentHandoff(kernel, null);
			const session = getKernelSession(kernel);
			if (session) {
				setSessionHandoff(session, null);
			}
		},
		execute,
		query,
		snapshot,
		tools: consentAgentTools,
	};
};
