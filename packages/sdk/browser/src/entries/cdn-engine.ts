/**
 * `dist/inth.engine.js`: the full hosted policies client loaded on demand by
 * `inth.js` / `inth.hosted.js` once the visitor interacts, has stored consent,
 * or needs a non-simple policy flow.
 */

import { publishDevToolsLauncher } from '@inth/sdk-ui/utils/devtools-launcher';

import type { CreateConsentClientContext } from '../create-consent-client-with';
import { createHostedGlobal as createHostedGlobalBase } from '../create-hosted-global';
import { HOSTED_ENGINE_KEY } from '../thin/load-engine-file';
import { version } from '../version';

const createHostedGlobal = (context: CreateConsentClientContext = {}) =>
	createHostedGlobalBase({
		publishDevToolsLauncher,
		...context,
	});

(window as unknown as Record<string, unknown>)[HOSTED_ENGINE_KEY] = {
	createHostedGlobal,
	version,
};
