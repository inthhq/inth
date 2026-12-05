/**
 * Internal hooks connecting `attachBannerActions` to the page engine's native
 * folding IAB banner (in-place fold expand and Save), without pulling IAB
 * preference code into the first-load shell.
 *
 * @internal
 */

import type { AstroConsentClient } from '../astro-consent-client.model';

export interface IABSurfaceHooks {
	expand: (
		tab: 'purposes' | 'vendors',
		modality?: 'keyboard' | 'pointer'
	) => Promise<void>;
	save: () => Promise<void>;
}

const hooks = new WeakMap<AstroConsentClient, IABSurfaceHooks>();

export const registerIABSurfaceHooks = function registerIABSurfaceHooks(
	client: AstroConsentClient,
	surfaceHooks: IABSurfaceHooks
): void {
	hooks.set(client, surfaceHooks);
};

export const readIABSurfaceHooks = function readIABSurfaceHooks(
	client: AstroConsentClient
): IABSurfaceHooks | undefined {
	return hooks.get(client);
};
