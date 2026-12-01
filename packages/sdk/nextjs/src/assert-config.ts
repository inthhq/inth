/**
 * Server-side config validation for `defineConsentConfig`.
 *
 * Browser bundles resolve `#assert-config` to `./assert-config-browser`
 * instead, so `@inth/sdk/server` (and its policy-rule presets and testing
 * transport) never enters the first-load client bundle.
 *
 * @internal
 */

import type { ConsentMode } from '@inth/sdk/modes';
import { normalizeRoutePrefix, resolveServerMode } from '@inth/sdk/server';

import type { ConsentConfig } from './config';
import { BACKEND_URL_ENV, readProjectUrlFromEnv } from './config';

/**
 * Accepts `/`-relative paths (`/api/consent`) and absolute `http(s)` URLs.
 * Protocol-relative `//host` and bare `api/consent` are rejected: the
 * server helpers resolve relative values against the request host, and
 * both would resolve somewhere the author did not intend.
 */
const isConsentURL = function isConsentURL(value: string): boolean {
	if (value.startsWith('/')) {
		return !value.startsWith('//');
	}
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
};

const assertConsentURL = function assertConsentURL(
	field: string,
	value: unknown
): void {
	if (value === undefined) {
		return;
	}
	if (typeof value !== 'string' || !isConsentURL(value)) {
		throw new TypeError(
			`@inth/nextjs: defineConsentConfig \`${field}\` must be an absolute http(s) URL or a \`/\`-relative path, received ${JSON.stringify(value)}.`
		);
	}
};

/**
 * Checks a config's `routePrefix` and removes its trailing slashes. A
 * `/`-relative path goes through the shared check, which rejects `/`; an
 * absolute `http(s)` URL is kept; anything else is rejected.
 *
 * @throws {TypeError} When the prefix is `/`, or neither a path nor an
 * absolute `http(s)` URL.
 * @internal
 */
export const checkRoutePrefix = function checkRoutePrefix(
	routePrefix: string
): string {
	if (typeof routePrefix === 'string' && routePrefix.startsWith('/')) {
		return normalizeRoutePrefix('@inth/nextjs', routePrefix);
	}
	assertConsentURL('routePrefix', routePrefix);
	return routePrefix.replace(/\/+$/u, '');
};

/**
 * The checks `defineConsentConfig` runs on the server.
 *
 * @throws {TypeError} See {@link defineConsentConfig}.
 * @internal
 */
export const assertConsentConfig = function assertConsentConfig(
	config: ConsentConfig
): void {
	if (typeof config !== 'object' || config === null) {
		throw new TypeError('@inth/nextjs: defineConsentConfig expects an object.');
	}
	const projectUrl = config.projectUrl ?? readProjectUrlFromEnv();
	const { mode } = resolveServerMode({
		adapter: '@inth/nextjs',
		backendHint: `Set ${BACKEND_URL_ENV} at build time, or \`projectUrl\` in inth.config.ts.`,
		checkBackend: true,
		mode: config.mode as ConsentMode | undefined,
		projectUrl,
		proxy: config.proxy,
		routePrefix:
			config.routePrefix === undefined
				? undefined
				: checkRoutePrefix(config.routePrefix),
	});
	assertConsentURL('projectUrl', projectUrl);
	if (mode?.type === 'manifest') {
		assertConsentURL('mode.manifestUrl', mode.manifestUrl);
		assertConsentURL('mode.geoUrl', mode.geoUrl);
	}
};
