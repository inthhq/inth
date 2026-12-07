/**
 * `@inth/astro/api` — the schema-3 consent route the integration injects at
 * `${routePrefix}/[...path]`.
 *
 * Serves `${routePrefix}/v1/consent/manifest`, `${routePrefix}/v1/consent/wording`,
 * and `${routePrefix}/v1/consent/init`.
 */

import type { APIRoute, GetStaticPaths } from 'astro';
import options from 'virtual:inth/options';

import { createConsentRouteHandlers } from './create-consent-route-handlers';

const handlers = createConsentRouteHandlers({ options });

export const GET: APIRoute = ({ locals, params, request }) =>
	handlers.GET(request, { locals, path: params.path });

/**
 * The paths a prerendered route writes: only the schema-3 manifest.
 */
export const getStaticPaths: GetStaticPaths = () => [
	{ params: { path: 'v1/consent/manifest' } },
];
