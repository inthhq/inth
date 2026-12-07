/** One-tag IAB TCF install on the policies session. Load instead of `inth.js`. */
import { hosted } from '@inth/sdk-core/modes';
import { mountRuntimeIAB } from '@inth/sdk-core/runtime/on-demand';
import { policies, saveSessionIABSurface } from '@inth/sdk-core/session';
import {
	createSessionIAB,
	destroyIABStub,
	initializeIABStub,
} from '@inth/sdk-iab';
import { publishDevToolsLauncher } from '@inth/sdk-ui/utils/devtools-launcher';

import { createGlobalWith } from '../create-global-with';
import { createScriptTagConsentClient } from '../create-script-tag-consent-client';
import { autoInit, installGlobal } from '../global';
import { mountSessionIABUI } from '../iab/mount-session-iab-ui';
import { manifest } from '../transports/manifest';

const api = installGlobal(
	Object.assign(
		createGlobalWith(
			{
				createIAB: createSessionIAB,
				mountIAB: mountRuntimeIAB,
				mountUI: mountSessionIABUI,
				onStart: (options) => {
					if (options.iab !== false && options.iab?.enabled !== false) {
						initializeIABStub();
					}
					return destroyIABStub;
				},
				pkg: '@inth/sdk/iab-client',
				publishDevToolsLauncher,
				saveIABSurface: saveSessionIABSurface,
			},
			createScriptTagConsentClient
		),
		{ hosted, manifest, policies }
	)
);
if (api.pkg !== '@inth/sdk/iab-client') {
	throw new Error('Load inth.iab.js instead of inth.js or inth.headless.js.');
}
autoInit(api);
