/**
 * The consent route as an h3 v1 handler, for Nitro v2 (Nuxt 3 and 4).
 */
import type { V3Manifest } from '@inth/sdk/schema/v3';
import type { ManifestFetch } from '@inth/sdk/server';
import { defineEventHandler, sendWebResponse, toWebRequest } from 'h3';
import type { EventHandlerRequest, H3Event } from 'h3';

import { createConsentRoute } from './create-consent-route';

interface LegacyRouteDependencies {
	fetch: ManifestFetch;
	manifest?: V3Manifest;
	useRuntimeConfig: (event?: H3Event<EventHandlerRequest>) => unknown;
}

/** @internal */
export const createLegacyConsentRoute = function createLegacyConsentRoute({
	fetch,
	manifest,
	useRuntimeConfig,
}: LegacyRouteDependencies) {
	const route = createConsentRoute({ manifest });
	return defineEventHandler(async (event) =>
		sendWebResponse(
			event,
			await route({
				fetch,
				request: toWebRequest(event),
				runtimeConfig: useRuntimeConfig(event),
				wildcard: (event.context.params as Record<string, string> | undefined)
					?._,
			})
		)
	);
};
