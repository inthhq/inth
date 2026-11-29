import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		AhrefsAnalytics?: {
			sendEvent: (
				name: string,
				options?: {
					props?: Record<string, string>;
					meta?: Record<string, unknown>;
				}
			) => void;
		};
	}
}

/**
 * Ahrefs Analytics vendor manifest.
 *
 * Loads Ahrefs Web Analytics and passes the project key via `data-key`. Ahrefs
 * Web Analytics is cookieless, so the script is consent-gated on `measurement`
 * and unloaded when consent is revoked.
 */
export const ahrefsAnalyticsManifest = {
	...vendorManifestContract,
	category: 'measurement',
	install: [
		{
			async: true,
			attributes: {
				'data-key': '{{key}}',
			},

			src: 'https://analytics.ahrefs.com/analytics.js',
			type: 'loadScript',
		},
	],
	vendor: 'ahrefs-analytics',
	vendorDetails: {
		homepageUrl: 'https://ahrefs.com/web-analytics',
		legalName: 'Ahrefs Pte. Ltd.',
		name: 'Ahrefs Web Analytics',
		privacyPolicyUrl: 'https://ahrefs.com/legal/privacy-policy',
	},
} as const satisfies VendorManifest;

export interface AhrefsAnalyticsOptions {
	/**
	 * Your Ahrefs Web Analytics project key.
	 */
	key: string;

	/**
	 * Custom loader URL.
	 * @default 'https://analytics.ahrefs.com/analytics.js'
	 */
	scriptUrl?: string;
}

/**
 * Builds the serializable manifest behind {@link ahrefsAnalytics}.
 */
export const resolveAhrefsAnalyticsManifest =
	function resolveAhrefsAnalyticsManifest({
		key,
	}: Omit<AhrefsAnalyticsOptions, 'scriptUrl'>): ResolvedManifest {
		return getCompiledManifest(ahrefsAnalyticsManifest, { key });
	};

/**
 * What the Inth server may set for this vendor. The npm helper calls the same
 * resolver; its other options stay npm-only. Marked pure so a bundler drops
 * it from an npm bundle that never reads it.
 */
export const remote =
	/* @__PURE__ */
	defineRemote(
		'ahrefsAnalytics',
		{
			key: {
				example: 'aBcD1234eFgH5678',
				kind: 'id',
				label: 'Project key',
				pattern: '^[A-Za-z0-9_-]+$',
				required: true,
			},
		},
		resolveAhrefsAnalyticsManifest
	);

/**
 * Creates an Ahrefs Analytics script.
 *
 * The Ahrefs SDK exposes its runtime API on `window.AhrefsAnalytics` after
 * load. This helper only models the serializable script manifest.
 *
 * @see https://ahrefs.com/web-analytics
 *
 * @remarks When `key` is missing or blank, the
 *   helper logs `ahrefsAnalytics: missing or invalid key` with
 *   `console.error` and returns a script that never loads.
 *
 * @example
 * ```ts
 * import { ahrefsAnalytics } from '@inth/integrations/ahrefs-analytics';
 *
 * ahrefsAnalytics({ key: 'YOUR_PROJECT_KEY' });
 * ```
 */
export const ahrefsAnalytics = function ahrefsAnalytics(
	options: AhrefsAnalyticsOptions
): Script {
	const key = readId(options.key);
	if (key === undefined) {
		return skipMissingId('ahrefsAnalytics', 'key', {
			category: 'measurement',
			manifest: ahrefsAnalyticsManifest,
		});
	}

	return withScriptUrl(
		resolvedManifestToScript(resolveAhrefsAnalyticsManifest({ key })),
		options.scriptUrl
	);
};
