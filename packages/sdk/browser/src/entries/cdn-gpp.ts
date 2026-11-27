/**
 * `dist/inth.gpp.js` — IAB GPP as a second script tag.
 *
 * Works with `inth.js`, `inth.hosted.js`, `inth.headless.js` and `inth.iab.js`,
 * in either order.
 */

import {
	createSessionGPP,
	destroyGPPStub,
	initializeGPPStub,
} from '@inth/sdk-iab/gpp';

import type { ConsentClient } from '../consent-client.model';
import type { GlobalApi, QueuedCall } from '../global';
import { GLOBAL_NAME } from '../global-name';

type GlobalWindow = Window & {
	[GLOBAL_NAME]?: GlobalApi | QueuedCall[];
};

initializeGPPStub();

const provided = { createGPP: createSessionGPP, destroyGPPStub };
const removeStubWhenOff = function removeStubWhenOff(
	client: ConsentClient
): void {
	if (client.options.gpp === false) {
		destroyGPPStub();
	}
};

const existing = (window as GlobalWindow)[GLOBAL_NAME];
if (existing && !Array.isArray(existing)) {
	if (typeof existing.provideGPP === 'function') {
		try {
			existing.provideGPP(provided);
		} catch (error) {
			destroyGPPStub();
			throw error;
		}
		existing.onInit(removeStubWhenOff);
	} else {
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			'@inth/sdk: inth.gpp.js needs a newer inth.js. Load both from the same version.'
		);
	}
} else {
	(window as GlobalWindow)[GLOBAL_NAME] = [
		...(existing ?? []),
		['provideGPP', provided],
		['onInit', removeStubWhenOff],
	];
}
