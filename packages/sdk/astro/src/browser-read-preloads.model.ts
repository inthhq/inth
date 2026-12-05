/**
 * What a page with no server first paint can preload for the browser's
 * first consent read.
 *
 * A page rendered once for every visitor carries no decision, so the
 * browser reads the manifest, the visitor's place from `geoUrl` and the
 * wording after its consent engine loads. Preloading them from `<head>` starts them while
 * the page's JavaScript downloads, and the transport's own `fetch` then
 * picks up the preloaded responses.
 *
 * @internal
 */

import { V3_ROUTES } from '@inth/sdk/schema/v3';
import type { V3Manifest } from '@inth/sdk/schema/v3';

import { toClientOptions } from './client-options.model';
import type {
	AstroServerConfig,
	InthResolvedOptions,
} from './inth-options.model';
import { buildAstroManifestOptions } from './transport-resolvers.model';
import type { TransportOptions } from './transport-resolvers.model';

/**
 * The wording URL the browser will ask for, when the snapshot leaves it no
 * choice: every policy uses the manifest's template set and one language is
 * offered. The query matches the transport's own, keys sorted.
 */
const wordingUrl = function wordingUrl(
	snapshot: V3Manifest | undefined,
	base: string
): string | undefined {
	if (!snapshot) {
		return undefined;
	}
	const { default: language, offer, templateSet } = snapshot.wording;
	const oneLanguage = offer.length === 1 && offer[0] === language;
	const oneSet = Object.values(snapshot.policies).every(
		(policy) => (policy.templateSet ?? templateSet) === templateSet
	);
	if (!oneLanguage || !oneSet) {
		return undefined;
	}
	const query = new URLSearchParams({ lang: language, set: templateSet });
	return `${base}${V3_ROUTES.wording}?${query.toString()}`;
};

/**
 * The URLs the browser's manifest transport reads first, in the order it
 * asks for them, or none when the server already resolved the visitor or
 * the reads carry headers a preload cannot match.
 *
 * @param options - The integration's resolved options.
 * @param config - The server boot payload the browser receives.
 * @returns Same-shape URLs to preload with `as="fetch"`.
 * @internal
 */
export const browserReadPreloads = function browserReadPreloads(
	options: InthResolvedOptions,
	config: AstroServerConfig
): string[] {
	if (options.mode.type !== 'manifest' || config.initialFirstPaint?.init) {
		return [];
	}
	const read = buildAstroManifestOptions(
		toClientOptions(options) as TransportOptions,
		config
	);
	if (!read || Object.keys(read.headers ?? {}).length > 0) {
		return [];
	}
	const base = (read.manifestBaseURL ?? read.backendURL).replace(/\/+$/u, '');
	const urls: string[] = [];
	// A country the server passed on as an override reaches the transport
	// before init, which then asks no geo route.
	const placeKnown =
		read.territory !== undefined ||
		config.initialOverrides?.country !== undefined;
	if (!placeKnown && read.geoUrl) {
		urls.push(read.geoUrl);
	}
	urls.push(read.manifestUrl ?? `${base}${V3_ROUTES.manifest}`);
	const wording = wordingUrl(options.mode.snapshot, base);
	if (wording) {
		urls.push(wording);
	}
	return urls;
};
