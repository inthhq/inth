'use client';

/**
 * The quickstart components as one client module. A Server Component that
 * imports them from `@inth/nextjs` gets one client reference for all three, so
 * the bundler keeps them in one scope, as it would behind an app's own
 * `'use client'` wrapper. Separate references each start a module scope of
 * their own, which costs first-load bytes in Turbopack.
 *
 * @internal
 */
export { InthProvider } from './inth-provider';
export {
	DeferredConsentBanner as ConsentBanner,
	DeferredOptOutConfirmation as OptOutConfirmation,
} from '@inth/react/deferred';
