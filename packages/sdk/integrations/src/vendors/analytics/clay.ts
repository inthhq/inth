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

interface ClaydarClient {
	giveCookieConsent?: () => void;
	denyCookieConsent?: () => void;
	push?: (command: unknown) => unknown;
}

declare global {
	interface Window {
		Claydar?: ClaydarClient;
	}
}

export const clayManifest = {
	...vendorManifestContract,
	category: 'marketing',
	install: [
		{
			async: true,
			src: 'https://static.claydar.com/init.v1.js?id={{siteParam}}',
			type: 'loadScript',
		},
	],
	onConsentDenied: [
		{ queue: 'Claydar', type: 'pushToQueue', value: ['denyCookieConsent'] },
		{ global: 'Claydar', method: 'denyCookieConsent', type: 'callGlobal' },
	],
	onConsentGranted: [
		{ queue: 'Claydar', type: 'pushToQueue', value: ['giveCookieConsent'] },
		{ global: 'Claydar', method: 'giveCookieConsent', type: 'callGlobal' },
	],
	onLoadDenied: [
		{ queue: 'Claydar', type: 'pushToQueue', value: ['denyCookieConsent'] },
		{ global: 'Claydar', method: 'denyCookieConsent', type: 'callGlobal' },
	],
	onLoadGranted: [
		{ queue: 'Claydar', type: 'pushToQueue', value: ['giveCookieConsent'] },
		{ global: 'Claydar', method: 'giveCookieConsent', type: 'callGlobal' },
	],
	persistAfterConsentRevoked: true,
	target: 'body',
	vendor: 'clay',
	vendorDetails: {
		homepageUrl: 'https://www.clay.com/',
		legalName: 'Clay Labs Inc.',
		name: 'Clay',
		privacyPolicyUrl: 'https://www.clay.com/privacy',
	},
} as const satisfies VendorManifest;

export interface ClayOptions {
	/** Public site ID from the loader's id query parameter. */
	siteId: string;
	/** Override URL. Keep the id query parameter because Clay reads its own src. */
	scriptUrl?: string;
}

export const resolveClayManifest = function resolveClayManifest({
	siteId,
}: Pick<ClayOptions, 'siteId'>): ResolvedManifest {
	return getCompiledManifest(clayManifest, {
		siteParam: encodeURIComponent(siteId),
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'clay',
		{
			siteId: {
				example: 'a1b2c3d4',
				kind: 'id',
				label: 'Site ID',
				pattern: '^[A-Za-z0-9_-]+$',
				required: true,
			},
		},
		resolveClayManifest
	);

/**
 * Loads Clay only after marketing consent.
 * @remarks Keep the default reload on revocation. Clay has no tracking stop API.
 * @example clay({ siteId: 'YOUR_SITE_ID' });
 * @see https://university.clay.com/docs/website-tracking
 */
export const clay = function clay(options: ClayOptions): Script {
	const siteId =
		typeof options?.siteId === 'string' ? readId(options.siteId) : undefined;
	if (siteId === undefined) {
		return skipMissingId('clay', 'siteId', {
			category: 'marketing',
			manifest: clayManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(resolveClayManifest({ siteId })),
		options.scriptUrl
	);
};
