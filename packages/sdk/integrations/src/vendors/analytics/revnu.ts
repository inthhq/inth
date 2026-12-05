import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	CallGlobalStep,
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		revnu?: {
			consent: (state: 'denied' | 'granted' | 'pending') => boolean;
			getContext: () => Record<string, unknown>;
			siteKey: string;
		};
	}
}

const grantRevnu = {
	args: ['granted'],
	global: 'revnu',
	method: 'consent',
	type: 'callGlobal',
} satisfies CallGlobalStep;

/**
 * `consent('denied')` deletes the `revnu_aid` and `revnu_attr` cookies, their
 * local storage copies and the session ID, and stops sending.
 */
const denyRevnu = {
	...grantRevnu,
	args: ['denied'],
} satisfies CallGlobalStep;

/**
 * Revnu Tag vendor manifest.
 *
 * The tag loads with `data-consent="pending"`, so it sets nothing and sends
 * nothing until Inth passes the measurement decision to `revnu.consent()`.
 * That covers a refusal that lands while the tag still downloads. The tag
 * stays on the page after a refusal, because `v1.js` runs only once per page
 * and a later grant needs the same instance.
 */
export const revnuManifest = {
	...vendorManifestContract,
	category: 'measurement',
	install: [
		{
			async: true,
			attributes: {
				'data-consent': 'pending',
				'data-site': '{{siteKey}}',
			},

			src: 'https://revnu.com/v1.js',
			type: 'loadScript',
		},
	],
	onConsentDenied: [denyRevnu],
	onConsentGranted: [grantRevnu],
	onLoadDenied: [denyRevnu],
	onLoadGranted: [grantRevnu],
	persistAfterConsentRevoked: true,
	vendor: 'revnu',
	vendorDetails: {
		homepageUrl: 'https://revnu.com/',
		legalName: 'IT5 Inc.',
		name: 'Revnu',
		privacyPolicyUrl: 'https://revnu.com/privacy',
	},
} as const satisfies VendorManifest;

export interface RevnuOptions {
	/**
	 * Your public Revnu site key, which starts with `rk_`. Find it in Revnu
	 * under Ads → Revnu Tag → Install Details and Keys. Never pass the
	 * `rsk_live_` server event key here.
	 */
	siteKey: string;
	/**
	 * Revnu Tag script URL.
	 * @default 'https://revnu.com/v1.js'
	 */
	scriptUrl?: string;
}

/**
 * Builds the serializable manifest behind {@link revnu}.
 */
export const resolveRevnuManifest = function resolveRevnuManifest({
	siteKey,
}: Omit<RevnuOptions, 'scriptUrl'>): ResolvedManifest {
	return getCompiledManifest(revnuManifest, { siteKey });
};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; its other options stay npm-only. Marked pure so a bundler drops
 * it from an npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'revnu',
		{
			siteKey: {
				example: 'rk_a1b2c3d4e5f6',
				kind: 'id',
				label: 'Site key',
				pattern: '^rk_[A-Za-z0-9_-]{1,128}$',
				required: true,
			},
		},
		resolveRevnuManifest
	);

/**
 * Revnu Tag, which attributes visits from AI assistants, search and ads to
 * revenue.
 *
 * @see https://revnu.com/docs/revnu-tag
 *
 * @remarks When `siteKey` is missing or blank, the helper logs
 *   `revnu: missing or invalid siteKey` with `console.error` and returns a
 *   script that never loads.
 *
 * @example
 * ```ts
 * import { revnu } from '@inth/integrations/revnu';
 *
 * revnu({ siteKey: 'rk_YOUR_SITE_KEY' });
 * ```
 */
export const revnu = function revnu({
	siteKey,
	scriptUrl,
}: RevnuOptions): Script {
	const normalizedSiteKey = readId(siteKey);
	if (normalizedSiteKey === undefined) {
		return skipMissingId('revnu', 'siteKey', {
			category: 'measurement',
			manifest: revnuManifest,
		});
	}

	return withScriptUrl(
		resolvedManifestToScript(
			resolveRevnuManifest({ siteKey: normalizedSiteKey })
		),
		scriptUrl
	);
};
