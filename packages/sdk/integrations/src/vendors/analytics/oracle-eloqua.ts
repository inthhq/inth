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
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		_elqQ?: { push: (...commands: unknown[][]) => unknown };
	}
}

const eloquaBaseManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	onConsentDenied: [
		{
			args: [['elqOptOut']],
			global: '_elqQ',
			method: 'push',
			type: 'callGlobal',
		},
	],
	onConsentGranted: [
		{
			args: [['elqOptIn']],
			global: '_elqQ',
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: [['elqTrackPageView']],
			global: '_elqQ',
			method: 'push',
			type: 'callGlobal',
		},
	],
	onLoadGranted: [
		{
			args: [['elqOptIn']],
			global: '_elqQ',
			method: 'push',
			type: 'callGlobal',
		},
		{
			args: [['elqTrackPageView']],
			global: '_elqQ',
			method: 'push',
			type: 'callGlobal',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'oracle-eloqua',
	vendorDetails: {
		homepageUrl: 'https://www.oracle.com/cx/marketing/automation/',
		legalName: 'Oracle Corporation',
		name: 'Oracle Eloqua',
		privacyPolicyUrl: 'https://www.oracle.com/legal/privacy/',
	},
} satisfies Omit<VendorManifest, 'install'>;

export const eloquaTrackingManifest = {
	...eloquaBaseManifest,
	install: [
		{ ifUndefined: true, name: '_elqQ', type: 'setGlobal', value: [] },
		{
			queue: '_elqQ',
			type: 'pushToQueue',
			value: ['elqSetSiteId', '{{siteId}}'],
		},
		{
			async: true,
			src: 'https://img.en25.com/i/elqCfg.min.js',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

const eloquaFirstPartyManifest = {
	...eloquaBaseManifest,
	install: [
		{ ifUndefined: true, name: '_elqQ', type: 'setGlobal', value: [] },
		{
			queue: '_elqQ',
			type: 'pushToQueue',
			value: ['elqSetSiteId', '{{siteId}}'],
		},
		{
			queue: '_elqQ',
			type: 'pushToQueue',
			value: ['elqUseFirstPartyCookie', '{{firstPartyCookieDomain}}'],
		},
		{
			async: true,
			src: 'https://img.en25.com/i/elqCfg.min.js',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

export interface EloquaTrackingOptions {
	/** Eloqua site ID. */
	siteId: string | number;
	/** Optional first-party tracking hostname. */
	firstPartyCookieDomain?: string;
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** Custom or proxied loader URL. */
	scriptUrl?: string;
}

export const resolveEloquaTrackingManifest =
	function resolveEloquaTrackingManifest({
		category = 'marketing',
		firstPartyCookieDomain,
		siteId,
	}: {
		category?: Script['category'];
		firstPartyCookieDomain?: string;
		siteId: string;
	}): ResolvedManifest {
		const domain = trimToUndefined(firstPartyCookieDomain);
		return getCompiledManifest(
			domain ? eloquaFirstPartyManifest : eloquaTrackingManifest,
			{
				category,
				firstPartyCookieDomain: domain,
				siteId,
			}
		);
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'eloquaTracking',
		{
			firstPartyCookieDomain: {
				example: 'tracking.example.com',
				kind: 'hostname',
				label: 'First-party cookie hostname',
				required: false,
			},
			siteId: {
				example: '1973398186',
				kind: 'id',
				label: 'Site ID',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveEloquaTrackingManifest
	);

/**
 * Loads Oracle Eloqua asynchronous tracking after marketing consent, opts in
 * and tracks on grant, and sends elqOptOut on revocation.
 *
 * @example eloquaTracking({ siteId: '1973398186' });
 * @see https://docs.oracle.com/en/cloud/saas/marketing/eloqua-user/Help/EloquaAsynchronousTrackingScripts/EloquaAsynchronousTrackingScripts.htm
 */
export const eloquaTracking = function eloquaTracking(
	options: EloquaTrackingOptions
): Script {
	const category = options?.category ?? 'marketing';
	const siteId = readId(options?.siteId);
	if (!siteId) {
		return skipMissingId('eloquaTracking', 'siteId', {
			category,
			manifest: eloquaTrackingManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveEloquaTrackingManifest({
				category,
				firstPartyCookieDomain: options.firstPartyCookieDomain,
				siteId,
			})
		),
		options.scriptUrl
	);
};
