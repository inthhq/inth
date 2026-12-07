/**
 * Manifest mode for `@inth/angular`: resolves `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session (`createManifestTransport`),
 * falling back to `/v1/consent/init` when a territory or wording cannot be
 * answered from the manifest table.
 *
 * @packageDocumentation
 */

import type {
	AngularManifestMode,
	ManifestModeOptions,
} from './session-contract';

export type { AngularManifestMode, ManifestModeOptions };

/**
 * Resolve policies from a schema-3 consent manifest (`/v1/consent/manifest`
 * and `/v1/consent/wording`), falling back to `/v1/consent/init` when needed.
 *
 * @param options - Optional `projectUrl`, known `territory` or `inputs`,
 *   custom `fetch`, and extra `headers`.
 * @returns A manifest mode descriptor for `provideInth()`'s `mode`.
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): AngularManifestMode {
	return { ...options, type: 'manifest' };
};
