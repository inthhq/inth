import type { Script } from '@inth/sdk/engine';

import { compileManifest } from './engine/compile-manifest';
import { resolvedManifestToScript } from './engine/runtime';
import type { ResolvedManifest, VendorManifest } from './vendor-manifest.model';

export {
	RUNTIME_VALUE_KIND,
	VENDOR_MANIFEST_KIND,
	VENDOR_MANIFEST_SCHEMA_VERSION,
	runtimeDateValue,
	runtimeTimestampValue,
	vendorManifestContract,
} from './vendor-manifest.model';
export type {
	CallGlobalStep,
	ConsentSignalType,
	ConstructGlobalStep,
	DefineGlobalMethodsStep,
	DefineQueueClassStep,
	DefineQueueFunctionStep,
	DefineQueueMethodsStep,
	DefineQueueProxyStep,
	DefineStubFunctionStep,
	GlobalMethodBehavior,
	LoadScriptStep,
	ManifestCategoryCondition,
	ManifestContract,
	ManifestStep,
	PushToQueueStep,
	ResolvedManifest,
	RuntimeValue,
	SetCookieStep,
	SetGlobalPathStep,
	SetGlobalStep,
	VendorManifest,
} from './vendor-manifest.model';

const manifestCache = new WeakMap<
	VendorManifest,
	Map<string, ResolvedManifest>
>();

const serializeConfigValue = function serializeConfigValue(
	value: unknown
): string {
	if (value === undefined) {
		return 'undefined';
	}

	if (value === null) {
		return 'null';
	}

	if (Array.isArray(value)) {
		return `[${value.map((item) => serializeConfigValue(item)).join(',')}]`;
	}

	if (typeof value === 'object') {
		// The key only needs a stable order. `localeCompare` would load the ICU
		// collator on the first vendor helper call of a page.
		const entries = Object.entries(value as Record<string, unknown>).sort(
			([left], [right]) => (left < right ? -1 : 1)
		);

		return `{${entries
			.map(
				([key, nestedValue]) =>
					`${JSON.stringify(key)}:${serializeConfigValue(nestedValue)}`
			)
			.join(',')}}`;
	}

	return `${typeof value}:${String(value)}`;
};

const getManifestCacheKey = function getManifestCacheKey(
	config: Record<string, unknown>
): string {
	return serializeConfigValue(config);
};

/**
 * Compiles a `VendorManifest` + config into its serializable
 * `ResolvedManifest`. Repeated calls with the same manifest object and an
 * equal config return the same cached object, so callers must not mutate it.
 */
export const getCompiledManifest = function getCompiledManifest(
	manifest: VendorManifest,
	config: Record<string, unknown>
): ResolvedManifest {
	const cacheKey = getManifestCacheKey(config);
	let configCache = manifestCache.get(manifest);

	if (!configCache) {
		configCache = new Map<string, ResolvedManifest>();
		manifestCache.set(manifest, configCache);
	}

	const cached = configCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const compiled = compileManifest(manifest, config);
	configCache.set(cacheKey, compiled);

	return compiled;
};

/**
 * Compiles a `VendorManifest` + config into a `Script` object.
 */
export const resolveManifest = function resolveManifest(
	manifest: VendorManifest,
	config: Record<string, unknown> = {}
): Script {
	return resolvedManifestToScript(getCompiledManifest(manifest, config));
};
