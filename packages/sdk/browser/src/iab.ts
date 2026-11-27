import type { WithProjectUrl } from '@inth/sdk-core/runtime';
/** Optional browser entry with the IAB TCF session CMP and preference UI. */
import {
	createSessionIAB,
	destroyIABStub,
	initializeIABStub,
} from '@inth/sdk-iab';

import { createConsentClient as createClient } from './client';
import type {
	ConsentClient,
	ConsentClientOptions,
} from './consent-client.model';
import { mountSessionIABUI } from './iab/mount-session-iab-ui';

/**
 * Create an IAB-capable browser client without starting it.
 * @returns The client, with one policies runtime shared by ordinary and IAB UI.
 */
export const createConsentClient = (
	options: WithProjectUrl<ConsentClientOptions>
): ConsentClient =>
	createClient(options, {
		createIAB: createSessionIAB,
		mountUI: mountSessionIABUI,
		onStart: () => {
			if (options.iab !== false && options.iab?.enabled !== false) {
				initializeIABStub();
			}
			return destroyIABStub;
		},
		pkg: '@inth/sdk/iab-client',
	});

/**
 * Create and start an IAB-capable browser client.
 * @returns The started client. CMP controls are on `client.runtime.iab`.
 */
export const init = (
	options: WithProjectUrl<ConsentClientOptions>
): ConsentClient => {
	const client = createConsentClient(options);
	client.start();
	return client;
};

export { hosted } from '@inth/sdk-core/modes';
export { policyPacks } from '@inth/sdk-core/session';
export type { PolicyPacksOptions } from '@inth/sdk-core/session';
export { manifest } from './transports/manifest';
export { mountSessionIABUI as mountIABConsentUI } from './iab/mount-session-iab-ui';
export type {
	ConsentClient,
	ConsentClientOptions,
	ConsentUIOptions,
} from './consent-client.model';
export { iab } from '@inth/sdk-iab';
export { version } from './version';
