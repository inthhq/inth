import { rememberedRegistry } from '../modules/script-loader/remembered-registry.store';
import type { ScriptLoaderOptions } from '../modules/script-loader/script-loader.model';
import type { ConsentRuntimeOptions } from './consent-runtime.model';

/**
 * The signature settings `experimentalScriptRegistry` asks for, or
 * `undefined` when the registry is off.
 *
 * @internal
 */
export const scriptRegistrySignatures = function scriptRegistrySignatures(
	option: ConsentRuntimeOptions['experimentalScriptRegistry']
):
	| Pick<
			NonNullable<ScriptLoaderOptions['registry']>,
			'requireSignatures' | 'signingKeys'
	  >
	| undefined {
	if (option === true) {
		return { requireSignatures: false, signingKeys: 'production' };
	}
	if (typeof option !== 'object' || option === null) {
		return undefined;
	}
	return {
		requireSignatures: option.requireSignatures === true,
		signingKeys: option.signingKeys === 'preview' ? 'preview' : 'production',
	};
};

/**
 * How the script loader reads the Inth script registry's sources, or
 * `undefined` when `experimentalScriptRegistry` is off or there is no
 * document to load scripts into.
 *
 * @param callsInit - Whether the runtime asks `/v1/consent/init`. One that never
 * does, such as with `enabled: false` or a `consentSource`, has only the
 * list its prefetch carries. One that does, with persistence on,
 * remembers the last list its `projectUrl` answered with, for when init
 * fails. `persistence: false` stores nothing, this list included.
 * @internal
 */
export const scriptRegistry = function scriptRegistry(
	options: Pick<
		ConsentRuntimeOptions,
		'experimentalScriptRegistry' | 'persistence' | 'projectUrl'
	>,
	callsInit: boolean
): ScriptLoaderOptions['registry'] {
	const signatures = scriptRegistrySignatures(
		options.experimentalScriptRegistry
	);
	if (!signatures || typeof document === 'undefined') {
		return undefined;
	}
	const memory =
		callsInit && options.persistence !== false
			? rememberedRegistry(options.projectUrl)
			: undefined;
	return memory
		? { memory, waitForInit: callsInit, ...signatures }
		: { waitForInit: callsInit, ...signatures };
};
