/**
 * `@inth/sdk` — consent for sites with or without a build step.
 *
 * Runs the Inth policies session against your project URL (`/v1/consent/init`,
 * `/v1/consent/state`, `/v1/consent/commands`). Pass `contract: policies({ ... })`
 * to supply session options such as `onIdentityTokenExpired`. The headless
 * subset lives at `@inth/sdk/headless`.
 *
 * @example
 * ```ts
 * import { init } from '@inth/sdk';
 * import '@inth/sdk/styles.css'; // only with `ui: { shadow: false }`
 *
 * const inth = init({ projectUrl: 'https://your-project.inth.app' });
 * inth.on('consent', (snapshot) => console.log(snapshot.effectivePermissions));
 * ```
 */

import { createConsentClient as createClient } from './client';
import type {
	ConsentClient,
	ConsentClientOptionsWithBackend,
} from './consent-client.model';

const PKG = '@inth/sdk';

/**
 * Create the page's client without starting it. Call `start()` to resolve
 * the policy and mount the UI.
 */
export const createConsentClient = function createConsentClient(
	options: ConsentClientOptionsWithBackend
): ConsentClient {
	return createClient(options, {
		loadSessionUI: () => import('./ui/session-ui'),
		pkg: PKG,
	});
};

/** Create and start the page's client, mounting the UI unless `ui: false`. */
export const init = function init(
	options: ConsentClientOptionsWithBackend
): ConsentClient {
	const client = createConsentClient(options);
	client.start();
	return client;
};

export {
	ACTION_ATTRIBUTE,
	PREFERENCES_HASH,
	PRIVACY_CHOICES_ATTRIBUTE,
} from './client';
export type { PageAction } from './client';
export { getEventDispatcher } from '@inth/sdk-core/events';
export type {
	EventDispatcher,
	EventProperties,
	RuntimeEventDispatcherOptions as GetEventDispatcherOptions,
} from '@inth/sdk-core/events';
export { hosted } from '@inth/sdk-core/modes';
export type { HostedMode } from '@inth/sdk-core/modes';
export { policies } from '@inth/sdk-core/session';
export type { PoliciesOptions } from '@inth/sdk-core/session';
export {
	ACTIVATED_ATTRIBUTE,
	activateGatedScripts,
	CATEGORY_ATTRIBUTE,
} from './activate-gated-scripts';
export { manifest } from './transports/manifest';
export type {
	BrowserManifestMode,
	ManifestModeOptions,
} from './transports/manifest';
export type {
	ConsentBannerOptions,
	ConsentClient,
	ConsentClientBaseOptions,
	ConsentClientEventMap,
	ConsentClientOptions,
	ConsentDialogOptions,
	ConsentModeName,
	ConsentSaveInput,
	ConsentUIHandle,
	ConsentUIOptions,
	ScriptTagClientOptions,
} from './consent-client.model';
export { createNoticeAtCollectionLink } from './ui/create-notice-at-collection-link';
export type {
	NoticeAtCollectionLinkHandle,
	NoticeAtCollectionLinkOptions,
} from './ui/create-notice-at-collection-link';
export {
	bindPrivacyChoicesLink,
	createPrivacyChoicesLink,
} from './ui/create-privacy-choices-link';
export type {
	PrivacyChoicesLinkHandle,
	PrivacyChoicesLinkOptions,
} from './ui/create-privacy-choices-link';
export { mountSessionUI } from './ui/session-ui';
export type {
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from './ui/session-ui';
export { version } from './version';
export type {
	ConsentSnapshot,
	ConsentState,
	OptOutLinkVariant,
	OptOutLock,
	OptOutResult,
	OptOutState,
	OptOutTranslations,
	OptOutVia,
	ResolvedOptOutState,
	ResolvedVendor,
	Vendor,
	VendorChoice,
} from '@inth/sdk-core';
