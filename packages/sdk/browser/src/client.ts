import type {
	ConsentClient,
	ConsentClientOptions,
} from './consent-client.model';
import {
	createConsentClientWith,
	factoryMode,
	hostedMode,
} from './create-consent-client-with';
import type {
	CreateConsentClientContext,
	ResolvedMode,
} from './create-consent-client-with';

export {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
} from './create-consent-client-with';
export type {
	CreateConsentClientContext,
	PageAction,
} from './create-consent-client-with';

const hasOwnSessionBackend = (contract: unknown): boolean =>
	typeof contract === 'object' &&
	contract !== null &&
	(contract as { contract?: unknown }).contract === 2 &&
	(contract as { hasOwnBackend?: unknown }).hasOwnBackend === true;

/**
 * Read the transport from the options: a factory such as `manifest()`, a
 * `testing()` value, or the hosted backend at `projectUrl` for `hosted()`
 * and no mode. Mode names are a script-tag feature.
 */
const resolveMode = function resolveMode(
	options: ConsentClientOptions,
	pkg: string
): ResolvedMode {
	const { mode } = options;
	if (typeof mode === 'function') {
		return factoryMode(mode);
	}
	// A `testing()` value carries its transport, not enumerable.
	if (typeof mode === 'object' && 'transport' in mode && mode.transport) {
		return { factory: mode.transport, name: 'testing' };
	}
	if (mode !== undefined && mode.type !== 'hosted') {
		throw new Error(
			`${pkg}: \`mode\` must be hosted() or manifest() from ${pkg}, or testing() from @inth/sdk/testing. Mode names like ${JSON.stringify(mode)} work only in the script-tag builds.`
		);
	}
	if (
		options.projectUrl === undefined &&
		(options.enabled === false || hasOwnSessionBackend(options.contract))
	) {
		// Disabled or self-backed session: contract-1 transport is never used.
		return {
			factory: Object.assign(
				() => ({
					init: () =>
						Promise.reject(new Error(`${pkg}: \`projectUrl\` is required.`)),
				}),
				{ kind: 'hosted' as const }
			),
			name: 'hosted',
		};
	}
	return hostedMode(options.projectUrl, pkg);
};

/**
 * Create the page's consent client without starting it.
 *
 * @returns The client. Call `start()` to resolve the policy and mount.
 * @throws {Error} When there is no backend URL and `mode` is not
 *   `testing()`, or `mode` is not one this entry takes.
 */
export const createConsentClient = function createConsentClient(
	options: ConsentClientOptions,
	context: CreateConsentClientContext = {}
): ConsentClient {
	return createConsentClientWith(
		options,
		resolveMode(options, context.pkg ?? '@inth/sdk'),
		context
	);
};
