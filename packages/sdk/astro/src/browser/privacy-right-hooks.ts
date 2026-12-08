/**
 * Internal hook connecting `attachBannerActions` to the page engine's
 * session surfaces, so a `<PrivacyChoicesLink />` named after a right and
 * clicked before the engine attached still presses that right. Kept apart
 * from the surfaces so the first-load shell stays small.
 *
 * @internal
 */

import type { AstroConsentClient } from '../astro-consent-client.model';

export interface PrivacyRightHooks {
	/**
	 * Press the right link `control` as the persistent link does, once the
	 * surfaces are attached. `false` when there was nothing to press.
	 */
	press: (control: string) => Promise<boolean>;
}

const hooks = new WeakMap<AstroConsentClient, PrivacyRightHooks>();

export const registerPrivacyRightHooks = function registerPrivacyRightHooks(
	client: AstroConsentClient,
	rightHooks: PrivacyRightHooks
): void {
	hooks.set(client, rightHooks);
};

export const readPrivacyRightHooks = function readPrivacyRightHooks(
	client: AstroConsentClient
): PrivacyRightHooks | undefined {
	return hooks.get(client);
};
