import type { V3Manifest } from '@inth/sdk/schema/v3';

import clientManifestSnapshot from '#inth/client-manifest-snapshot';

import type { NuxtMode } from './nuxt-mode';

/**
 * Attaches the build-bundled schema-3 client snapshot (for
 * `manifest({ resolve: 'browser' })`) and request consent headers (for
 * `hosted()` / `manifest()`) to the browser mode descriptor.
 *
 * @internal
 */
export const withClientData = function withClientData(
	mode: NuxtMode,
	headers: Record<string, string>
): NuxtMode {
	if (mode.type === 'manifest' && mode.resolve === 'browser') {
		const snapshot =
			clientManifestSnapshot &&
			typeof clientManifestSnapshot === 'object' &&
			'schema' in clientManifestSnapshot &&
			(clientManifestSnapshot as { schema?: unknown }).schema === 3
				? (clientManifestSnapshot as unknown as V3Manifest)
				: undefined;
		return snapshot && !mode.snapshot
			? { ...mode, snapshot, source: undefined }
			: mode;
	}
	if (mode.type === 'hosted' && Object.keys(headers).length > 0) {
		return {
			...mode,
			headers: {
				...headers,
				...((mode as { headers?: Record<string, string> }).headers ?? {}),
			},
		};
	}
	return mode;
};
