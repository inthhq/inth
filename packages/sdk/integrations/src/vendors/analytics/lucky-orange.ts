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

export interface LuckyOrangeApi {
	$internal: { ready: (module: string) => Promise<unknown> };
	privacy: {
		setConsentStatus: (consented: boolean) => void;
		getConsentStatus?: () => boolean;
	};
}

export interface LuckyOrangeQueue {
	push: (entry: ['ready', (api: LuckyOrangeApi) => void]) => unknown;
}

declare global {
	interface Window {
		LOQ?: LuckyOrangeQueue;
		LO?: LuckyOrangeApi;
	}
}

export const luckyOrangeManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			defer: true,
			src: 'https://tools.luckyorange.com/core/lo.js?site-id={{siteId}}',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'lucky-orange',
	vendorDetails: {
		homepageUrl: 'https://www.luckyorange.com/',
		legalName: 'Lucky Orange LLC',
		name: 'Lucky Orange',
		privacyPolicyUrl: 'https://www.luckyorange.com/legal/privacy-policy',
	},
} as const satisfies VendorManifest;

export interface LuckyOrangeOptions {
	/** Site ID supplied by Lucky Orange. */
	siteId: string;
	/** Consent condition required before loading. @default 'measurement' */
	category?: Script['category'];
	/** Custom or proxied loader URL. */
	scriptUrl?: string;
}

export const resolveLuckyOrangeManifest = function resolveLuckyOrangeManifest({
	category = 'measurement',
	siteId,
}: Omit<LuckyOrangeOptions, 'scriptUrl'>): ResolvedManifest {
	return getCompiledManifest(luckyOrangeManifest, {
		category,
		siteId: encodeURIComponent(siteId),
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'luckyOrange',
		{
			siteId: {
				example: '12345678',
				kind: 'id',
				label: 'Site ID',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveLuckyOrangeManifest
	);

/**
 * Loads Lucky Orange only after measurement consent.
 * Keep reloadOnConsentRevoked enabled to stop running recording code on revocation.
 *
 * @example luckyOrange({ siteId: 'YOUR_SITE_ID' });
 * @see https://www.luckyorange.com/
 */
export const luckyOrange = function luckyOrange(
	options: LuckyOrangeOptions
): Script {
	const category = options?.category ?? 'measurement';
	const siteId = readId(options?.siteId);
	if (!siteId) {
		return skipMissingId('luckyOrange', 'siteId', {
			category,
			manifest: luckyOrangeManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(resolveLuckyOrangeManifest({ category, siteId })),
		options.scriptUrl
	);
};
