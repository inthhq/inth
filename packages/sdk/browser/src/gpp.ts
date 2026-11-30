/**
 * `@inth/sdk/gpp` — IAB GPP for a bundled `@inth/sdk` client. Script-tag pages
 * load `inth.gpp.js` instead.
 */

import type { RuntimeGPPOptions } from '@inth/sdk-core/runtime';
import { createSessionGPP } from '@inth/sdk-iab/gpp';
import type { GPPHandle } from '@inth/sdk-iab/gpp';

import type { ConsentClient } from './consent-client.model';

/**
 * Install `window.__gpp` against a policies client and keep its GPP string in
 * step with the visitor's choices.
 */
export const mountGPP = (
	client: ConsentClient,
	options: RuntimeGPPOptions = {}
): GPPHandle => createSessionGPP({ ...options, kernel: client.kernel });

export type { GPPHandle, GPPPingData } from '@inth/sdk-iab/gpp';
export type { RuntimeGPPOptions } from '@inth/sdk-core/runtime';
