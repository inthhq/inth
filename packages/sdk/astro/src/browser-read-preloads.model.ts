/**
 * What a page with no server first paint can preload for the browser's
 * first consent read.
 *
 * Manifests are server-only and carry inline normalized wording, so the
 * browser never preloads `/v1/consent/manifest`, `/v1/consent/wording`, or
 * a separate geo route.
 *
 * @internal
 */

import type {
	AstroServerConfig,
	InthResolvedOptions,
} from './inth-options.model';

/**
 * Returns no browser manifest preloads because manifests stay on the server.
 *
 * @internal
 */
export const browserReadPreloads = function browserReadPreloads(
	_options: InthResolvedOptions,
	_config: AstroServerConfig
): string[] {
	return [];
};
