import {
	createManifestTransport,
	policies,
	resolveManifestTerritory,
} from '@inth/sdk-core/session';
import type { FetchLike } from '@inth/sdk-core/session';

import type {
	ConsentClient,
	ConsentClientOptions,
} from './consent-client.model';
import { createConsentClientWith } from './create-consent-client-with';
import type {
	CreateConsentClientContext,
	ResolvedMode,
} from './create-consent-client-with';
import type { BrowserManifestMode } from './transports/manifest';

export {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
	PRIVACY_CHOICES_ATTRIBUTE,
} from './create-consent-client-with';
export type {
	CreateConsentClientContext,
	PageAction,
} from './create-consent-client-with';

const isManifestMode = (value: unknown): value is BrowserManifestMode =>
	typeof value === 'object' &&
	value !== null &&
	(value as { type?: unknown }).type === 'manifest';

const isTestingMode = (
	value: unknown
): value is {
	type: 'testing';
	sessionContract?: () => ResolvedMode['contract'];
} =>
	typeof value === 'object' &&
	value !== null &&
	(value as { type?: unknown }).type === 'testing';

const resolveMode = function resolveMode(
	options: ConsentClientOptions,
	pkg: string
): ResolvedMode {
	const { mode } = options;
	if (mode === undefined) {
		return { name: 'hosted' };
	}
	if (
		typeof mode === 'function' &&
		(mode as { kind?: unknown }).kind === 'hosted'
	) {
		const factoryProjectUrl = (mode as { projectUrl?: unknown }).projectUrl;
		return {
			name: 'hosted',
			projectUrl:
				typeof factoryProjectUrl === 'string' && factoryProjectUrl
					? factoryProjectUrl
					: undefined,
		};
	}
	if (typeof mode === 'object' && mode !== null) {
		if (mode.type === 'hosted') {
			return { name: 'hosted' };
		}
		if (isManifestMode(mode)) {
			return {
				manifest: mode,
				name: 'manifest',
				projectUrl: mode.projectUrl,
			};
		}
		if (isTestingMode(mode)) {
			const { sessionContract } = mode as {
				sessionContract?: () => ResolvedMode['contract'];
			};
			return {
				contract: sessionContract?.(),
				name: 'testing',
			};
		}
	}
	throw new Error(
		`${pkg}: \`mode\` must be hosted() or manifest() from ${pkg}, or testing() from @inth/sdk/testing. Mode names like ${JSON.stringify(mode)} work only in the script-tag builds.`
	);
};

/**
 * Builds a manifest-backed policies contract. Kept out of
 * `create-consent-client-with.ts` so hosted-only `inth.js` / `inth.hosted.js`
 * never bundle `@inth/sdk-core/session`'s manifest transport.
 *
 * @internal
 */
export const createManifestContract: NonNullable<
	CreateConsentClientContext['createManifestContract']
> = (manifest, projectUrl, onIdentityTokenExpired, sdkPackage) => {
	const territory = resolveManifestTerritory(manifest);
	const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
		backendURL: projectUrl,
		fetch: manifest.fetch as FetchLike | undefined,
		headers: manifest.headers,
		sdkPackage,
	};
	if (territory !== undefined) {
		manifestOptions.territory = territory;
	}
	const transport = createManifestTransport(manifestOptions);
	const sessionOptions: Parameters<typeof policies>[0] = { transport };
	if (onIdentityTokenExpired) {
		sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
	}
	return policies(sessionOptions);
};

/**
 * Create the page's policies consent client without starting it.
 */
export const createConsentClient = function createConsentClient(
	options: ConsentClientOptions,
	context: CreateConsentClientContext = {}
): ConsentClient {
	return createConsentClientWith(
		options,
		resolveMode(options, context.pkg ?? '@inth/sdk'),
		{ createManifestContract, ...context }
	);
};
