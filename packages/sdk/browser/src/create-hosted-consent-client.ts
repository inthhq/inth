import type {
	ConsentClient,
	HostedConsentClientOptions,
	ScriptTagClientOptions,
} from './consent-client.model';
import { createConsentClientWith } from './create-consent-client-with';
import type { CreateConsentClientContext } from './create-consent-client-with';

/**
 * Create a hosted policies consent client.
 *
 * @internal
 */
export const createHostedConsentClient = function createHostedConsentClient(
	options: ScriptTagClientOptions | HostedConsentClientOptions = {},
	context: CreateConsentClientContext = {}
): ConsentClient {
	const { mode: given } = options;
	const isHostedFactory =
		typeof given === 'function' &&
		(given as { kind?: unknown }).kind === 'hosted';
	const factoryProjectUrl = isHostedFactory
		? ((given as { projectUrl?: unknown }).projectUrl as string | undefined)
		: undefined;
	const modeName =
		isHostedFactory ||
		(typeof given === 'object' &&
			given !== null &&
			(given as { type?: unknown }).type === 'hosted')
			? 'hosted'
			: given;
	if (modeName !== undefined && modeName !== 'hosted') {
		throw new Error('@inth/sdk/hosted: only hosted mode is supported.');
	}
	return createConsentClientWith(
		options,
		{ name: 'hosted', projectUrl: factoryProjectUrl },
		context
	);
};
