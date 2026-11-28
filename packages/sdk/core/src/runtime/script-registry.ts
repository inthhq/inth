import type { ConsentKernel } from '../consent-kernel.model';
import { rememberedRegistry } from '../modules/script-loader/remembered-registry.store';
import type { RegistryMemory } from '../modules/script-loader/remembered-registry.store';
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

const modeProjectUrl = (
	mode: ConsentRuntimeOptions['mode']
): string | undefined => {
	if (typeof mode !== 'function') {
		return undefined;
	}
	const { projectUrl } = mode as { projectUrl?: unknown };
	return typeof projectUrl === 'string' && projectUrl.trim().length > 0
		? projectUrl
		: undefined;
};

const isUnavailableRegistry = (value: unknown): boolean =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	(value as { unavailable?: unknown }).unavailable === true;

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
	let remembered: unknown = Symbol('nothing remembered yet');
	const sync = (snapshot: ReturnType<ConsentKernel['getSnapshot']>): void => {
		if (
			snapshot.policyPending ||
			(snapshot.scriptRegistry === null &&
				snapshot.resolution.status === 'failed') ||
			snapshot.scriptRegistry === remembered ||
			isUnavailableRegistry(snapshot.scriptRegistry) ||
			(snapshot.scriptRegistry !== null && snapshot.explicitChoice === null)
		) {
			return;
		}
		remembered = snapshot.scriptRegistry;
		memory.write(snapshot.scriptRegistry);
	};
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
		'experimentalScriptRegistry' | 'mode' | 'persistence' | 'projectUrl'
	>,
	callsInit: boolean
): ScriptLoaderOptions['registry'] {
	const signatures = scriptRegistrySignatures(
		options.experimentalScriptRegistry
	);
	if (!signatures || typeof document === 'undefined') {
		return undefined;
	}
	const backendUrl = modeProjectUrl(options.mode) ?? options.projectUrl;
	const memory =
		callsInit && options.persistence !== false
			? rememberedRegistry(backendUrl)
			: undefined;
	return memory
		? { memory, waitForInit: callsInit, ...signatures }
		: { waitForInit: callsInit, ...signatures };
};
