/**
 * The script-tag engines' `loadManifestRuntime` runtime module: the
 * manifest runtime from `inth.manifests.js`.
 *
 * @packageDocumentation
 * @internal
 */

import type { RemoteManifestRuntime } from '@inth/sdk-core/modules/script-loader';

import { readNonce } from '../script-tag-options.model';
import { MANIFESTS_KEY } from './manifests-file';
import type { ManifestsFile } from './manifests-file';
import { loadPartFile } from './part-file';
import { partIntegrity } from './part-integrity';
import { partSrc } from './part-src';

// Read while this file runs: `currentScript` is the runtime's own tag.
const own =
	typeof document === 'undefined'
		? null
		: (document.currentScript as HTMLScriptElement | null);

/**
 * The manifest runtime, from `inth.manifests.js` at this version
 * (`partSrc`), next to `inth.js` / `inth.hosted.js`. The `loadManifestRuntime`
 * runtime module of the script-tag builds.
 *
 * @throws {Error} When the file has no URL, fails to load, or is from
 * another release; the loader then reports that remote scripts do not load.
 * @internal
 */
export const loadManifestsFile = async function loadManifestsFile(
	configuredNonce?: string
): Promise<RemoteManifestRuntime> {
	const src = partSrc('manifests', own, own?.src);
	if (!src) {
		throw new Error('inth.manifests.js has no URL');
	}
	const nonce = configuredNonce ?? (own ? readNonce(own) : undefined);
	const file = await loadPartFile<ManifestsFile>(
		MANIFESTS_KEY,
		src,
		nonce,
		partIntegrity('manifests')
	);
	if (!file) {
		throw new Error(
			`inth.manifests.js did not load from ${src}, or is from another release`
		);
	}
	return file;
};
