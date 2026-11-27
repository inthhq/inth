import { hosted, manifest } from '@inth/tanstack-start';
import {
	createConsentStateHandler,
	resolveConsent,
} from '@inth/tanstack-start/server';
import { createServerFn } from '@tanstack/react-start';

import { BENCH_BACKEND_URL, getBenchManifestUrl } from './manifest-url';

/**
 * Direct-init first paint for the `ssr` arm: asks `${projectUrl}/v1/consent/init`
 * on every request via `hosted()` mode so backend latency lands in page TTFB.
 */
export const getDirectInitConsentState = createServerFn({
	method: 'GET',
}).handler(async () => {
	const { getRequest } = await import('@tanstack/react-start/server');
	const request = getRequest();
	return await resolveConsent({
		mode: hosted(),
		projectUrl: BENCH_BACKEND_URL,
		request,
	});
});

/**
 * Manifest first paint for the `manifest-ssr` arms. `manifestUrl` points at
 * the fixture manifest (with the cold token when set), the same source URL
 * the `/api/inth/$` mounts use, so the loader and the routes share one
 * in-process cache entry.
 */
export const getManifestConsentState = createServerFn({
	method: 'GET',
}).handler(
	createConsentStateHandler({
		mode: manifest({ manifestUrl: getBenchManifestUrl() }),
		projectUrl: BENCH_BACKEND_URL,
		routePrefix: '/api/inth',
	})
);
