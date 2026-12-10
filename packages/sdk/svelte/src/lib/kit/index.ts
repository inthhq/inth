/**
 * `@inth/svelte/kit` — the SvelteKit layer for the policies session.
 *
 * `InthProvider` is the root for `+layout.svelte`. Everything else is
 * server-only: keep it to `hooks.server.ts`, `+*.server.ts` and `+server.ts`.
 * A browser build resolves this path to `./browser`, which has only
 * `InthProvider`, so no server module reaches the client.
 */
export type { InthHandle, InthHandleOptions } from './inth-handle';
export { inthHandle } from './inth-handle';
export type { LoadConsentOptions } from './load-consent';
export { loadConsent } from './load-consent';
export type {
	ConsentProxyOptions,
	ConsentRouteHandlersFor,
	ConsentRouteOptions,
} from './create-consent-route';
export { createConsentRoute } from './create-consent-route';
export type {
	ConsentRequestInputs,
	ConsentRequestOptions,
	InthLocals,
} from './kit-locals.model';
export type { InthProviderState } from '../manager-options.model';
export type { SerializedFirstPaint } from '../first-paint.model';
export type { HostedMode } from '@inth/sdk/modes';
export { hosted } from '@inth/sdk/modes';
export type {
	ManifestModeOptions,
	SvelteManifestMode,
	SvelteManifestMode as ManifestMode,
} from '../transports/manifest';
export { manifest } from '../transports/manifest';
export {
	firstPaintForRequest,
	firstPaintHas,
	readVerifiedState,
	resolveFirstPaint,
} from '@inth/sdk/session';
export type {
	FirstPaint,
	FirstPaintOptions,
	FirstPaintResult,
	HasTarget,
	ReadVerifiedStateOptions,
	VerifiedState,
} from '@inth/sdk/session';
export type { ConsentConfig } from '../config';
export { default as InthProvider } from './inth-provider.svelte';
