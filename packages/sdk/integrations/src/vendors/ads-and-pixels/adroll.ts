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

type AdrollMethod = 'setProperties' | 'identify' | 'track';
type AdrollQueue = unknown[] &
	Partial<Record<AdrollMethod, (...args: unknown[]) => void>> & {
		f?: string[];
	};
declare global {
	interface Window {
		adroll?: AdrollQueue;
		adroll_adv_id?: string;
		adroll_pix_id?: string;
		adroll_version?: string;
		__adroll_loaded?: boolean;
	}
}

const ADROLL_METHODS = ['setProperties', 'identify', 'track'];

export const adrollPixelManifest = {
	...vendorManifestContract,
	category: 'marketing',
	install: [
		{
			ifUndefined: false,
			name: 'adroll_adv_id',
			type: 'setGlobal',
			value: '{{advertiserId}}',
		},
		{
			ifUndefined: false,
			name: 'adroll_pix_id',
			type: 'setGlobal',
			value: '{{pixelId}}',
		},
		{
			ifUndefined: false,
			name: 'adroll_version',
			type: 'setGlobal',
			value: '2.0',
		},
		{
			ifUndefined: false,
			name: '__adroll_loaded',
			type: 'setGlobal',
			value: true,
		},
		{ ifUndefined: true, name: 'adroll', type: 'setGlobal', value: [] },
		{
			path: ['adroll', 'f'],
			type: 'setGlobalPath',
			value: ADROLL_METHODS,
		},
		{
			methods: ADROLL_METHODS,
			preserveExisting: true,
			queueFormat: 'nameAndArgs',
			target: 'adroll',
			type: 'defineQueueMethods',
		},
		{
			args: ['pageView'],
			global: 'adroll',
			method: 'track',
			type: 'callGlobal',
		},
		{
			async: true,
			src: 'https://s.adroll.com/j/{{advertiserPath}}/roundtrip.js',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'adroll',
	vendorDetails: {
		homepageUrl: 'https://www.adroll.com/',
		legalName: 'NextRoll, Inc.',
		name: 'AdRoll',
		privacyPolicyUrl: 'https://www.nextroll.com/privacy',
	},
} as const satisfies VendorManifest;

export interface AdrollPixelOptions {
	/** Account advertiser ID, also used in the loader path. */
	advertiserId: string;
	/** Pixel ID from the generated snippet. */
	pixelId: string;
	/** Override URL for the account-specific v2 loader. */
	scriptUrl?: string;
}

export const resolveAdrollPixelManifest = function resolveAdrollPixelManifest({
	advertiserId,
	pixelId,
}: Omit<AdrollPixelOptions, 'scriptUrl'>): ResolvedManifest {
	return getCompiledManifest(adrollPixelManifest, {
		advertiserId,
		advertiserPath: encodeURIComponent(advertiserId),
		pixelId,
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'adrollPixel',
		{
			advertiserId: {
				example: 'ABCDEFGHIJ1234567890KL',
				kind: 'id',
				label: 'Advertiser ID',
				pattern: '^[A-Za-z0-9]+$',
				required: true,
			},
			pixelId: {
				example: 'MNOPQRSTUV0987654321WX',
				kind: 'id',
				label: 'Pixel ID',
				pattern: '^[A-Za-z0-9]+$',
				required: true,
			},
		},
		resolveAdrollPixelManifest
	);

/**
 * Loads AdRoll v2 only after marketing consent and queues the initial page view.
 * @remarks Keep reload on revocation enabled. AdRoll has no documented stop API.
 * @example adrollPixel({ advertiserId: 'ADVERTISER_ID', pixelId: 'PIXEL_ID' });
 * @see https://help.adroll.com/hc/en-us/articles/360040116252
 */
export const adrollPixel = function adrollPixel(
	options: AdrollPixelOptions
): Script {
	const advertiserId = readId(options?.advertiserId);
	if (advertiserId === undefined) {
		return skipMissingId('adrollPixel', 'advertiserId', {
			category: 'marketing',
			manifest: adrollPixelManifest,
		});
	}
	const pixelId = readId(options.pixelId);
	if (pixelId === undefined) {
		return skipMissingId('adrollPixel', 'pixelId', {
			category: 'marketing',
			manifest: adrollPixelManifest,
		});
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolveAdrollPixelManifest({ advertiserId, pixelId })
		),
		options.scriptUrl
	);
};
