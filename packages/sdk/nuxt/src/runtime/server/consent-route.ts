/**
 * The consent route on `nuxt/server`, which every Nuxt server builder runs.
 * Nitro v2 (Nuxt 3 and 4) runs `./consent-route.legacy` instead.
 */
import { defineEventHandler, serverFetch, useRuntimeConfig } from 'nuxt/server';

import manifest from '#inth/manifest-snapshot';

import { createAppFetch } from './create-app-fetch';
import { createConsentRoute } from './create-consent-route';

const route = createConsentRoute({ manifest });

export default defineEventHandler((event) => {
	const runtimeConfig = useRuntimeConfig();
	return route({
		fetch: createAppFetch(
			(path, init) => serverFetch(event, path, init),
			runtimeConfig.app.baseURL
		),
		request: event.req,
		runtimeConfig,
		wildcard: event.context.params?._,
	});
});
