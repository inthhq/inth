/**
 * What of the resolved options reaches the browser. Shared by the build,
 * which serializes them into `virtual:inth/options`, and the server render,
 * which preloads what the browser will read.
 */

import type { InthResolvedOptions } from './inth-options.model';

const isSameOriginPath = (url: string | undefined): boolean =>
	url !== undefined && url.startsWith('/') && !url.startsWith('//');

/**
 * The options the browser receives: everything but what only the server
 * and the build read (such as any bundled manifest snapshot).
 *
 * @internal
 */
export const toClientOptions = function toClientOptions(
	resolved: InthResolvedOptions
): Partial<InthResolvedOptions> {
	const {
		clientEntrypoint: _clientEntrypoint,
		middleware: _middleware,
		onBuildError: _onBuildError,
		staticBannerManifest: _staticBannerManifest,
		staticBannerWording: _staticBannerWording,
		styles: _styles,
		...client
	} = resolved;
	if (client.mode.type === 'manifest') {
		const {
			snapshot: _snapshot,
			source: _source,
			...browserMode
		} = client.mode;
		// A top-level `projectUrl` on this site's own origin is its consent
		// route: the browser stays on it, and `manifest({ projectUrl })` is
		// only the backend the build and the server read. Any other
		// top-level URL leaves the mode's override as it was.
		if (isSameOriginPath(client.projectUrl)) {
			delete browserMode.projectUrl;
		}
		client.mode = browserMode;
	} else {
		delete client.routePrefix;
	}
	return client;
};
