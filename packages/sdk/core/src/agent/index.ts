/**
 * Consent tools for agents: read the site's consent and answer it in one
 * call, through the kernel rather than the page.
 *
 * ```ts
 * import { createConsentAgent } from '@inth/sdk/agent';
 *
 * const agent = createConsentAgent(runtime.kernel);
 * await agent.act({ steps: [{ action: 'refuse' }] });
 * ```
 *
 * An agent may read, refuse, withdraw, opt out of sale and acknowledge a
 * notice; those records carry `metadata.actor: 'agent'`. Anything that
 * switches consent on is handed to the person, who presses Save.
 *
 * @packageDocumentation
 */

// oxlint-disable-next-line oxc/no-barrel-file -- The subpath's public interface.
export { createConsentAgent } from './create-consent-agent';
export type {
	ConsentAgent,
	ConsentToolCallContext,
} from './create-consent-agent';
export {
	getConsentHandoff,
	setConsentHandoff,
	subscribeConsentHandoff,
} from './handoff.store';
export type { ConsentHandoff } from './handoff.store';
export { mountConsentAgent } from './mount-agent';
export type { ConsentModelContext } from './webmcp';
export {
	CONSENT_ACT_TOOL,
	CONSENT_QUERY_TOOL,
	CONSENT_SNAPSHOT_TOOL,
	consentAgentTools,
} from './tools';
export type { ConsentToolDefinition, ConsentToolName } from './tools';
export type {
	ConsentAgentAction,
	ConsentAgentActInput,
	ConsentAgentActResult,
	ConsentAgentCategory,
	ConsentAgentIABItem,
	ConsentAgentLock,
	ConsentAgentQueryInput,
	ConsentAgentQueryResult,
	ConsentAgentSale,
	ConsentAgentState,
	ConsentAgentStep,
	ConsentAgentVendor,
	RuntimeAgentMountOptions,
} from './types';
