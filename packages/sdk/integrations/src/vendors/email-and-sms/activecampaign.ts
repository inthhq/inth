import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import {
	runtimeTimestampValue,
	vendorManifestContract,
} from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		prismGlobalObjectAlias?: string;
		pgo?: ((...args: unknown[]) => void) & { q?: IArguments[]; l?: number };
	}
}

const activeCampaignCoreSteps = [
	{
		ifUndefined: false,
		name: 'prismGlobalObjectAlias',
		type: 'setGlobal',
		value: 'pgo',
	},
	{
		name: 'pgo',
		properties: { l: runtimeTimestampValue },
		queue: { property: 'q' },
		type: 'defineStubFunction',
	},
	{
		args: ['setAccount', '{{accountId}}'],
		global: 'pgo',
		type: 'callGlobal',
	},
	{ args: ['setTrackByDefault', false], global: 'pgo', type: 'callGlobal' },
] as const satisfies VendorManifest['install'];

const activeCampaignBaseManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	onConsentDenied: [
		{ args: ['setTrackByDefault', false], global: 'pgo', type: 'callGlobal' },
	],
	onConsentGranted: [
		{ args: ['process', 'allowTracking'], global: 'pgo', type: 'callGlobal' },
	],
	onLoadGranted: [
		{ args: ['process', 'allowTracking'], global: 'pgo', type: 'callGlobal' },
	],
	persistAfterConsentRevoked: true,
	vendor: 'activecampaign',
	vendorDetails: {
		homepageUrl: 'https://www.activecampaign.com/',
		legalName: 'ActiveCampaign, LLC',
		name: 'ActiveCampaign',
		privacyPolicyUrl: 'https://www.activecampaign.com/legal/privacy-policy',
	},
} satisfies Omit<VendorManifest, 'install'>;

export const activeCampaignTrackingManifest = {
	...activeCampaignBaseManifest,
	install: [
		...activeCampaignCoreSteps,
		{
			async: true,
			src: 'https://diffuser-cdn.app-us1.com/diffuser/diffuser.js',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

const activeCampaignEmailManifest = {
	...activeCampaignBaseManifest,
	install: [
		...activeCampaignCoreSteps,
		{ args: ['setEmail', '{{email}}'], global: 'pgo', type: 'callGlobal' },
		{
			async: true,
			src: 'https://diffuser-cdn.app-us1.com/diffuser/diffuser.js',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

export interface ActiveCampaignTrackingOptions {
	/** ActiveCampaign account ID from the tracking snippet. */
	accountId: string | number;
	/** Optional email passed to pgo('setEmail', email). */
	email?: string;
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** Regional or proxied loader URL. */
	scriptUrl?: string;
}

export const resolveActiveCampaignTrackingManifest =
	function resolveActiveCampaignTrackingManifest({
		accountId,
		category = 'marketing',
		email,
	}: {
		accountId: string;
		category?: Script['category'];
		email?: string;
	}): ResolvedManifest {
		const trimmedEmail = trimToUndefined(email);
		return getCompiledManifest(
			trimmedEmail
				? activeCampaignEmailManifest
				: activeCampaignTrackingManifest,
			{
				accountId,
				category,
				email: trimmedEmail,
			}
		);
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'activeCampaignTracking',
		{
			accountId: {
				example: '123456',
				kind: 'id',
				label: 'Account ID',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveActiveCampaignTrackingManifest
	);

/**
 * Loads ActiveCampaign site tracking after marketing consent.
 * Keep reloadOnConsentRevoked enabled.
 *
 * @example activeCampaignTracking({ accountId: '123456' });
 * @see https://help.activecampaign.com/hc/en-us/articles/360000872064-Site-tracking-and-the-GDPR
 */
export const activeCampaignTracking = function activeCampaignTracking(
	options: ActiveCampaignTrackingOptions
): Script {
	const category = options?.category ?? 'marketing';
	const accountId = readId(options?.accountId);
	if (!accountId) {
		return skipMissingId('activeCampaignTracking', 'accountId', {
			category,
			manifest: activeCampaignTrackingManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveActiveCampaignTrackingManifest({
				accountId,
				category,
				email: options.email,
			})
		),
		options.scriptUrl
	);
};
