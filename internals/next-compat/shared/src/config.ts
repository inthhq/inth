import { defineConsentConfig, hosted } from '@inth/nextjs';
import type { ConsentConfig } from '@inth/nextjs';

/**
 * Backend URL every fixture app proxies to its in-process stub.
 *
 * @remarks
 * Lives in a plain module on purpose. Importing a constant from a
 * `'use client'` module into a Server Component yields a client reference,
 * not the value, which silently breaks the server helpers.
 */
export const COMPAT_BACKEND_URL = '/api/inth';

/**
 * Where each app mounts the consent route from `@inth/nextjs/api` (or
 * `@inth/nextjs/pages`), which serves `manifest` and `init`.
 */
export const COMPAT_ROUTE_PREFIX = '/api/consent';

/**
 * Same-origin manifest route under {@link COMPAT_ROUTE_PREFIX}.
 */
export const COMPAT_MANIFEST_URL = `${COMPAT_ROUTE_PREFIX}/v1/consent/manifest`;

/**
 * The categories every cell's consent UI offers: the stub policy's
 * measurement and marketing. The server's first paint reads them from the
 * config as the browser does, so both offer the same choices.
 */
export const COMPAT_CONSENT_OPTIONS: NonNullable<ConsentConfig['options']> = {
	consentCategories: ['necessary', 'measurement', 'marketing'],
};

/**
 * Hosted mode against the stub: the server helpers and the browser call
 * the backend `/init`.
 *
 * @remarks
 * No cell wraps its `next.config.ts` in `withConsentManifest`, so nothing
 * finds a `inth.config.ts`; every helper and root gets its config passed
 * explicitly.
 */
export const COMPAT_HOSTED_CONFIG = defineConsentConfig({
	mode: hosted(),
	options: COMPAT_CONSENT_OPTIONS,
	projectUrl: COMPAT_BACKEND_URL,
});

/**
 * Manifest mode with the app's consent route: the server resolves init from
 * the backend `/manifest`, and the browser re-inits through
 * `${COMPAT_ROUTE_PREFIX}/v1/consent/init`, which resolves the cached manifest with the
 * request's geo headers. The route files read the same config.
 */
export const COMPAT_CONSENT_CONFIG = defineConsentConfig({
	options: COMPAT_CONSENT_OPTIONS,
	projectUrl: COMPAT_BACKEND_URL,
	routePrefix: COMPAT_ROUTE_PREFIX,
});

/**
 * Network-blocker rules for the tracker the network-blocker route calls from
 * `network-beacons.tsx`.
 */
export const COMPAT_TRACKER_RULES = [
	{ category: 'measurement' as const, domain: 'tracker.test' },
];
