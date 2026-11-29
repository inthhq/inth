import type { ConsentKernel } from '../consent-kernel.model';
import { MANIFEST_RUNTIME_LEVEL } from '../manifest-runtime/level';
import {
	createRegistryRememberer,
	rememberedRegistry,
} from '../modules/script-loader/remembered-registry.store';
import type { RegistryMemory } from '../modules/script-loader/remembered-registry.store';
import type { ScriptLoaderOptions } from '../modules/script-loader/script-loader.model';
import type {
	ConsentRuntimeModules,
	ConsentRuntimeOptions,
} from './consent-runtime.model';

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

const modeProjectUrl = (
	mode: ConsentRuntimeOptions['mode']
): string | undefined => {
	if (
		mode === null ||
		(typeof mode !== 'function' && typeof mode !== 'object')
	) {
		return undefined;
	}
	const { projectUrl } = mode as { projectUrl?: unknown };
	return typeof projectUrl === 'string' && projectUrl.trim().length > 0
		? projectUrl
		: undefined;
};

/**
 * Keeps `memory` in step with `/v1/consent/init` answers even on pages that
 * mount no scripts, so turning the registry off still clears a stale list.
 *
 * @internal
 */
export const rememberScriptRegistry = function rememberScriptRegistry(
	kernel: ConsentKernel,
	memory: RegistryMemory
): () => void {
	const sync = createRegistryRememberer(memory);
	sync(kernel.getSnapshot());
	return kernel.subscribe(sync);
};

/**
 * How the script loader reads the Inth script registry's sources, or
 * `undefined` when `experimentalScriptRegistry` is off or there is no
 * document to load scripts into.
 *
 * @internal
 */
export const scriptRegistry = function scriptRegistry(
	options: Pick<
		ConsentRuntimeOptions,
		| 'contract'
		| 'experimentalScriptRegistry'
		| 'mode'
		| 'persistence'
		| 'projectUrl'
	>,
	callsInit: boolean
): ScriptLoaderOptions['registry'] {
	const signatures = scriptRegistrySignatures(
		options.experimentalScriptRegistry
	);
	if (!signatures || typeof document === 'undefined') {
		return undefined;
	}
	const backendUrl =
		modeProjectUrl(options.mode) ??
		options.projectUrl ??
		options.contract?.backendURL;
	const memory =
		callsInit &&
		options.contract?.hasOfflinePolicy !== true &&
		options.persistence !== false
			? rememberedRegistry(backendUrl)
			: undefined;
	return memory
		? { memory, waitForInit: callsInit, ...signatures }
		: { waitForInit: callsInit, ...signatures };
};

/**
 * How the script loader runs the scripts `remoteScripts` turns on, or
 * `undefined` when it is off, there is no document to load them into, or
 * the host passed no `loadManifestRuntime` module.
 *
 * @internal
 */
export const remoteScripts = function remoteScripts(
	options: Pick<ConsentRuntimeOptions, 'remoteScripts'>,
	modules: Pick<ConsentRuntimeModules, 'loadManifestRuntime'>
): ScriptLoaderOptions['remote'] {
	if (options.remoteScripts !== true || typeof document === 'undefined') {
		return undefined;
	}
	if (!modules.loadManifestRuntime) {
		if (process.env.NODE_ENV !== 'production') {
			console.warn(
				'[inth] remoteScripts is on, but the runtime has no loadManifestRuntime module, so remote scripts do not load. Pass loadManifestRuntime from @inth/sdk/runtime.'
			);
		}
		return undefined;
	}
	return {
		level: MANIFEST_RUNTIME_LEVEL,
		loadRuntime: modules.loadManifestRuntime,
	};
};
