/**
 * Manifest mode for Svelte: resolves `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session (`createManifestTransport`),
 * falling back to `/v1/consent/init` when a territory or wording cannot be
 * answered from the manifest table.
 */
import {
	projectUrl as builtProjectUrl,
	snapshot as builtSnapshot,
} from '@inth/sdk/generated';
import type { V3Manifest } from '@inth/sdk/schema/v3';

/** Options for {@link manifest}. Every one is optional. */
export interface ManifestModeOptions {
	/** Project URL serving `/v1/consent/manifest` and `/v1/consent/wording`. */
	projectUrl?: string;
	/** Known visitor territory (`country` / `region`) for table lookups. */
	inputs?: {
		country?: string;
		region?: string;
	};
	/** Explicit territory code such as `'DE'` or `'US-CA'`. */
	territory?: string | null;
	/** Custom fetch implementation. */
	fetch?: typeof globalThis.fetch;
	/** Extra headers sent with manifest and init requests. */
	headers?: Record<string, string>;
	/**
	 * Inline schema-3 manifest snapshot, replacing the one `consentManifest()`
	 * downloaded at build time.
	 */
	snapshot?: V3Manifest;
	/**
	 * `'runtime'` skips any build-time snapshot and fetches the manifest from
	 * the backend at runtime.
	 */
	source?: 'build' | 'runtime';
}

/** Serializable manifest mode descriptor consumed by `<InthProvider mode>` and `inthHandle`. */
export interface SvelteManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

const isV3Manifest = (value: unknown): value is V3Manifest =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3 &&
	Array.isArray((value as { table?: unknown }).table);

/**
 * Resolve the visitor's policy from the schema-3 manifest and
 * `/v1/consent/wording`, falling back to `/v1/consent/init`.
 *
 * With no options it uses what `consentManifest()` from `@inth/svelte/vite`
 * downloaded: the schema-3 snapshot and the project URL read from
 * `VITE_INTH_PROJECT_URL`.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { ConsentBanner, InthProvider, manifest } from '@inth/svelte';
 * </script>
 *
 * <InthProvider mode={manifest()}>
 *   <ConsentBanner />
 * </InthProvider>
 * ```
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): SvelteManifestMode {
	const snapshot =
		options.source === 'runtime'
			? undefined
			: (options.snapshot ??
				(isV3Manifest(builtSnapshot) ? builtSnapshot : undefined));
	const resolvedProjectUrl = options.projectUrl ?? builtProjectUrl;
	const result: SvelteManifestMode = { ...options, type: 'manifest' };
	if (resolvedProjectUrl !== undefined) {
		result.projectUrl = resolvedProjectUrl;
	}
	if (snapshot !== undefined) {
		result.snapshot = snapshot;
	}
	return result;
};
