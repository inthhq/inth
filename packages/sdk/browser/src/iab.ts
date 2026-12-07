/** Optional browser entry with the IAB TCF session CMP and preference UI. */
import { mountRuntimeIAB } from '@inth/sdk-core/runtime/on-demand';
import { saveSessionIABSurface } from '@inth/sdk-core/session';
import {
	createSessionIAB,
	destroyIABStub,
	initializeIABStub,
} from '@inth/sdk-iab';

import { createConsentClient as createClient } from './client';
import type {
	ConsentClient,
	ConsentClientOptionsWithBackend,
} from './consent-client.model';
import { mountSessionIABUI } from './iab/mount-session-iab-ui';

/**
 * Create an IAB-capable browser client without starting it.
 * @returns The client, with one policies runtime shared by ordinary and IAB UI.
 */
export const createConsentClient = (
	options: ConsentClientOptionsWithBackend
): ConsentClient =>
	createClient(options, {
		createIAB: createSessionIAB,
		mountIAB: mountRuntimeIAB,
		mountUI: mountSessionIABUI,
		onStart: () => {
			if (options.iab !== false && options.iab?.enabled !== false) {
				initializeIABStub();
			}
			return destroyIABStub;
		},
		pkg: '@inth/sdk/iab-client',
		saveIABSurface: saveSessionIABSurface,
	});

/**
 * Create and start an IAB-capable browser client.
 * @returns The started client. CMP controls are on `client.runtime.iab`.
 */
export const init = (
	options: ConsentClientOptionsWithBackend
): ConsentClient => {
	const client = createConsentClient(options);
	client.start();
	return client;
};

export { hosted } from '@inth/sdk-core/modes';
export { policies } from '@inth/sdk-core/session';
export type { PoliciesOptions } from '@inth/sdk-core/session';
export { manifest } from './transports/manifest';
export { mountSessionIABUI as mountIABConsentUI } from './iab/mount-session-iab-ui';
export type {
	ConsentClient,
	ConsentClientOptions,
	ConsentUIOptions,
} from './consent-client.model';
export { iab } from '@inth/sdk-iab';
export { version } from './version';
