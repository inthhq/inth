import { hosted } from '@inth/sdk-core/modes';
import { policyPacks } from '@inth/sdk-core/session';

import type { CreateConsentClientContext } from './create-consent-client-with';
import { createGlobalWith } from './create-global-with';
import type { GlobalApiBase } from './create-global-with';
import { createScriptTagConsentClient } from './create-script-tag-consent-client';
import { manifest } from './transports/manifest';

export { autoInit, installGlobal } from './create-global-with';
export { GLOBAL_NAME } from './global-name';
export type { GlobalApiBase, QueuedCall } from './create-global-with';

/** The global API installed by `inth.headless.js` and `inth.iab.js`. */
export interface GlobalApi extends GlobalApiBase {
	hosted: typeof hosted;
	manifest: typeof manifest;
	policyPacks: typeof policyPacks;
}

/**
 * Build the global API with hosted and manifest modes on the policies session.
 */
export const createGlobal = function createGlobal(
	context: CreateConsentClientContext
): GlobalApi {
	return Object.assign(
		createGlobalWith(context, createScriptTagConsentClient),
		{ hosted, manifest, policyPacks }
	);
};
