/**
 * Client factory behind `inth.headless.js` and `inth.iab.js`, supporting
 * `hosted` (default) and `manifest` modes on the policies session.
 */
import { createManifestContract } from './client';
import type {
	ConsentClient,
	ScriptTagClientOptions,
} from './consent-client.model';
import { createConsentClientWith } from './create-consent-client-with';
import type {
	CreateConsentClientContext,
	ResolvedMode,
} from './create-consent-client-with';
import type { BrowserManifestMode } from './transports/manifest';

const resolveMode = function resolveMode(
	options: ScriptTagClientOptions
): ResolvedMode {
	const { mode } = options;
	if (mode === undefined || mode === 'hosted') {
		return { name: 'hosted' };
	}
	if (mode === 'manifest') {
		return {
			manifest: {
				inputs: {
					country: options.overrides?.country,
					region: options.overrides?.region,
				},
				projectUrl: options.projectUrl,
				type: 'manifest',
			},
			name: 'manifest',
		};
	}
	if (typeof mode === 'object' && mode !== null) {
		if (mode.type === 'hosted') {
			return { name: 'hosted' };
		}
		if (mode.type === 'manifest') {
			const manifestMode = mode as BrowserManifestMode;
			return {
				manifest: manifestMode,
				name: 'manifest',
				projectUrl: manifestMode.projectUrl,
			};
		}
	}
	return { name: 'hosted' };
};

/**
 * Create a script-tag policies client without starting it.
 *
 * @internal
 */
export const createScriptTagConsentClient =
	function createScriptTagConsentClient(
		options: ScriptTagClientOptions = {},
		context: CreateConsentClientContext = {}
	): ConsentClient {
		return createConsentClientWith(options, resolveMode(options), {
			createManifestContract,
			...context,
		});
	};
