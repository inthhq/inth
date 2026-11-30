/**
 * Catch-all schema-3 consent route for `/api/inth/*`, using the shipped
 * `@inth/svelte/kit` handler pointed at the local bench fixture with `proxy: true`.
 */
import { createConsentRoute } from '@inth/svelte/kit';

export const { DELETE, GET, OPTIONS, PATCH, POST, PUT } = createConsentRoute({
	projectUrl: '/api/bench-consent',
	proxy: true,
});
