import { hosted } from '@inth/sdk-core/modes';
import { policyPacks } from '@inth/sdk-core/session';

import type { CreateConsentClientContext } from './create-consent-client-with';
import { createGlobalWith } from './create-global-with';
import type { GlobalApiBase } from './create-global-with';
import { createHostedConsentClient } from './create-hosted-consent-client';

/** The global API installed by the hosted browser bundle (`inth.js` / `inth.hosted.js`). */
export interface HostedGlobalApi extends GlobalApiBase {
	hosted: typeof hosted;
	policyPacks: typeof policyPacks;
}

/**
 * Build the global API for hosted script-tag builds.
 *
 * @internal
 */
export const createHostedGlobal = function createHostedGlobal(
	context: CreateConsentClientContext = {}
): HostedGlobalApi {
	return Object.assign(
		createGlobalWith(
			{
				...context,
				pkg: context.pkg ?? '@inth/sdk/hosted',
			},
			createHostedConsentClient,
			'hosted'
		),
		{ hosted, policyPacks }
	);
};
