/**
 * `@inth/sdk/hosted`: the hosted client and stock UI.
 */
import type { WithProjectUrl } from '@inth/sdk-core/runtime';

import type {
	ConsentClient,
	HostedConsentClientOptions,
} from './consent-client.model';
import { createHostedConsentClient } from './create-hosted-consent-client';
import { mountConsentUI } from './ui/mount-consent-ui';

/**
 * Create a hosted client without starting it.
 *
 * @returns The client. Call `start()` to resolve the policy and mount.
 * @throws {Error} When options require another bundle.
 */
export const createConsentClient = function createConsentClient(
	options: WithProjectUrl<HostedConsentClientOptions>
): ConsentClient {
	return createHostedConsentClient(options, {
		loadSessionUI: () => import('./ui/session-ui'),
		mountUI: mountConsentUI,
		pkg: '@inth/sdk/hosted',
	});
};

/**
 * Create and start a hosted client, mounting the UI unless `ui: false`.
 *
 * @throws {Error} When options require another bundle.
 */
export const init = function init(
	options: WithProjectUrl<HostedConsentClientOptions>
): ConsentClient {
	const client = createConsentClient(options);
	client.start();
	return client;
};

export {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
} from './create-consent-client-with';
export type { PageAction } from './create-consent-client-with';
export {
	ACTIVATED_ATTRIBUTE,
	activateGatedScripts,
	CATEGORY_ATTRIBUTE,
} from './activate-gated-scripts';
export { hosted } from '@inth/sdk-core/modes';
export type { HostedMode } from '@inth/sdk-core/modes';
export { policyPacks } from '@inth/sdk-core/session';
export type { PolicyPacksOptions } from '@inth/sdk-core/session';
export type {
	ConsentBannerOptions,
	ConsentClient,
	ConsentClientEventMap,
	ConsentDialogOptions,
	HostedConsentClientOptions,
	ConsentSaveInput,
	ConsentTriggerOptions,
	ConsentUIHandle,
	ConsentUIOptions,
	TriggerPosition,
} from './consent-client.model';
export { mountConsentUI } from './ui/mount-consent-ui';
export { getEventDispatcher } from '@inth/sdk-core/events';
export type {
	EventDispatcher,
	EventProperties,
	RuntimeEventDispatcherOptions as GetEventDispatcherOptions,
} from '@inth/sdk-core/events';
export { version } from './version';
export type {
	ConsentSnapshot,
	ConsentState,
	OptOutState,
	ResolvedVendor,
	Vendor,
	VendorChoice,
} from '@inth/sdk-core';
