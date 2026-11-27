/** One-tag IAB install. Load instead of inth.js. */
import { policyPacks } from '@inth/sdk-core/session';
import { hosted } from '@inth/sdk-core/transports';
import { manifest } from '@inth/sdk-core/transports/manifest-browser';
import { createIAB, initializeIABStub, destroyIABStub } from '@inth/sdk-iab';
import { publishDevToolsLauncher } from '@inth/sdk-ui/utils/devtools-launcher';

import type { ScriptTagClientOptions } from '../consent-client.model';
import { createGlobalWith } from '../create-global-with';
import { createScriptTagConsentClient } from '../create-script-tag-consent-client';
import { autoInit, installGlobal } from '../global';
import { mountIABConsentUI } from '../iab/mount-iab-consent-ui';

const scriptElement =
	typeof document === 'undefined' ? null : document.currentScript;

const wantsPoliciesFromTag = (): boolean =>
	scriptElement?.getAttribute('data-contract') === 'policies';

const createIABScriptTagClient: typeof createScriptTagConsentClient = (
	options,
	context
) => {
	const contractValue = (options as { contract?: unknown } | undefined)
		?.contract;
	const resolved: ScriptTagClientOptions | undefined =
		contractValue === 'policies' ||
		(contractValue === undefined && wantsPoliciesFromTag())
			? {
					...options,
					contract: policyPacks(
						options?.onIdentityTokenExpired
							? { onIdentityTokenExpired: options.onIdentityTokenExpired }
							: undefined
					),
				}
			: options;
	return createScriptTagConsentClient(resolved, context);
};

const api = installGlobal(
	Object.assign(
		createGlobalWith(
			{
				createIAB,
				mountUI: mountIABConsentUI,
				onStart: (options) => {
					if (options.iab !== false && options.iab?.enabled !== false) {
						initializeIABStub();
					}
					return destroyIABStub;
				},
				pkg: '@inth/sdk/iab-client',
				publishDevToolsLauncher,
			},
			createIABScriptTagClient
		),
		{ hosted, manifest, policyPacks }
	)
);
if (api.pkg !== '@inth/sdk/iab-client') {
	throw new Error('Load inth.iab.js instead of inth.js or inth.headless.js.');
}
autoInit(api);
