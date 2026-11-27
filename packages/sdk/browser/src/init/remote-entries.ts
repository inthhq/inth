/**
 * The scripts the Inth server lists on `scriptRegistry.load`, as the init
 * script reads them before the engine: what each declares, not what it
 * runs. The engine's script loader checks and runs the manifests.
 *
 * @packageDocumentation
 * @internal
 */

import type { AllConsentNames, Script } from '@inth/sdk-core';
import {
	categoryConditionNames,
	MANIFEST_RUNTIME_LEVEL,
} from '@inth/sdk-core/manifest-runtime';
import type { SSRInitialData } from '@inth/sdk-core/runtime/deferred-snapshot';
import { runsAtManifestLevel } from '@inth/sdk-schema/types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export interface RemoteStandIns {
	scripts: Script[];
	categories: AllConsentNames[];
}

export const readRemoteStandIns = function readRemoteStandIns(
	data: SSRInitialData | undefined,
	codeScripts: readonly Script[]
): RemoteStandIns {
	const load = (data?.init?.scriptRegistry as { load?: unknown } | undefined)
		?.load;
	const result: RemoteStandIns = { categories: [], scripts: [] };
	if (!Array.isArray(load)) {
		return result;
	}
	const claimed = new Set(
		codeScripts.flatMap((script) => [
			script.integration ?? script.vendor ?? script.id,
			script.id,
		])
	);
	for (const entry of load) {
		const manifest = isRecord(entry) ? entry.manifest : undefined;
		const id = isRecord(entry) ? entry.id : undefined;
		const categories = isRecord(manifest)
			? categoryConditionNames(manifest.category)
			: null;
		if (
			typeof id !== 'string' ||
			!(isRecord(entry) && typeof entry.integration === 'string') ||
			!isRecord(manifest) ||
			manifest.vendor !== id ||
			!runsAtManifestLevel(manifest, MANIFEST_RUNTIME_LEVEL) ||
			!categories ||
			claimed.has(id)
		) {
			continue;
		}
		claimed.add(id);
		result.categories.push(...categories);
		result.scripts.push({
			alwaysLoad: manifest.alwaysLoad === true,
			callbackOnly: true,
			category: manifest.category as NonNullable<Script['category']>,
			id,
			integration: id,
			vendor: id,
		});
	}
	return result;
};

export const withCachedRegistry = function withCachedRegistry(
	data: SSRInitialData | undefined,
	cached: SSRInitialData | undefined
): SSRInitialData | undefined {
	const registry = data?.init?.scriptRegistry;
	const fallback = cached?.init?.scriptRegistry;
	if (
		!(data?.init && registry?.unavailable === true) ||
		!fallback ||
		fallback.unavailable === true
	) {
		return data;
	}
	return { ...data, init: { ...data.init, scriptRegistry: fallback } };
};
