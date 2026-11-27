import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { isHostname } from '../_shared/hostname';
import {
	readId,
	skipMissingId,
	skipScript,
} from '../_shared/required-id.model';
import { withScriptUrl } from '../_shared/script-url.model';

declare global {
	interface Window {
		piAId?: string | number;
		piCId?: string | number;
		piHostname?: string;
		piDomain?: string;
		pdt?: ((...args: unknown[]) => void) & { cq?: IArguments[] };
	}
}

export const pardotTrackingManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			ifUndefined: false,
			name: 'piAId',
			type: 'setGlobal',
			value: '{{piAId}}',
		},
		{
			ifUndefined: false,
			name: 'piCId',
			type: 'setGlobal',
			value: '{{piCId}}',
		},
		{
			ifUndefined: false,
			name: 'piDomain',
			type: 'setGlobal',
			value: '{{piDomain}}',
		},
		{
			ifUndefined: false,
			name: 'pdt',
			queue: { property: 'cq' },
			type: 'defineStubFunction',
		},
		{
			args: ['create', '{{piAId}}', '{{piCId}}', '{{piDomain}}'],
			global: 'pdt',
			type: 'callGlobal',
		},
		{ args: ['hideConsentBanner', null], global: 'pdt', type: 'callGlobal' },
		{ args: ['setOptIn', false], global: 'pdt', type: 'callGlobal' },
		{
			async: true,
			src: 'https://{{piDomain}}/pdt.js?aid={{piAId}}',
			type: 'loadScript',
		},
	],
	onConsentDenied: [
		{ args: ['revokeConsent'], global: 'pdt', type: 'callGlobal' },
	],
	onConsentGranted: [
		{ args: ['setOptIn', true], global: 'pdt', type: 'callGlobal' },
		{ args: ['sendPageView'], global: 'pdt', type: 'callGlobal' },
	],
	onLoadGranted: [
		{ args: ['setOptIn', true], global: 'pdt', type: 'callGlobal' },
		{ args: ['sendPageView'], global: 'pdt', type: 'callGlobal' },
	],
	persistAfterConsentRevoked: true,
	vendor: 'salesforce-pardot',
	vendorDetails: {
		homepageUrl: 'https://www.salesforce.com/marketing/b2b-automation/',
		legalName: 'Salesforce, Inc.',
		name: 'Salesforce Account Engagement',
		privacyPolicyUrl: 'https://www.salesforce.com/company/privacy/',
	},
} as const satisfies VendorManifest;

const pardotClassicManifest = {
	...pardotTrackingManifest,
	install: [
		{
			ifUndefined: false,
			name: 'piAId',
			type: 'setGlobal',
			value: '{{piAId}}',
		},
		{
			ifUndefined: false,
			name: 'piCId',
			type: 'setGlobal',
			value: '{{piCId}}',
		},
		{
			ifUndefined: false,
			name: 'piHostname',
			type: 'setGlobal',
			value: '{{piDomain}}',
		},
		{ async: true, src: 'https://pi.pardot.com/pd.js', type: 'loadScript' },
	],
	onConsentDenied: [],
	onConsentGranted: [],
	onLoadGranted: [],
	persistAfterConsentRevoked: undefined,
} as const satisfies VendorManifest;

export interface PardotTrackingOptions {
	/** Account ID from the tracking snippet. */
	piAId: string | number;
	/** Campaign ID from the tracking snippet. */
	piCId: string | number;
	/** Tracker hostname, required for the consent API. */
	piDomain?: string;
	/** Classic tracker hostname. @default 'pi.pardot.com' */
	piHostname?: string;
	/** The consent API must be enabled in Account Engagement. @default 'consent' */
	mode?: 'consent' | 'classic';
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** Custom or proxied loader URL. */
	scriptUrl?: string;
}

export const resolvePardotTrackingManifest =
	function resolvePardotTrackingManifest({
		category = 'marketing',
		mode = 'consent',
		piAId,
		piCId,
		piDomain,
	}: {
		category?: Script['category'];
		mode?: 'consent' | 'classic';
		piAId: string;
		piCId: string;
		piDomain: string;
	}): ResolvedManifest {
		return getCompiledManifest(
			mode === 'classic' ? pardotClassicManifest : pardotTrackingManifest,
			{
				category,
				piAId: Number(piAId),
				piCId: Number(piCId),
				piDomain: piDomain.toLowerCase(),
			}
		);
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'pardotTracking',
		{
			mode: {
				default: 'consent',
				kind: 'enum',
				label: 'Tracking mode',
				values: ['consent', 'classic'],
			},
			piAId: {
				example: '123456',
				kind: 'id',
				label: 'Account ID (piAId)',
				pattern: '^[1-9][0-9]{0,14}$',
				required: true,
			},
			piCId: {
				example: '654321',
				kind: 'id',
				label: 'Campaign ID (piCId)',
				pattern: '^[1-9][0-9]{0,14}$',
				required: true,
			},
			piDomain: {
				example: 'go.example.com',
				kind: 'hostname',
				label: 'Tracker hostname',
				required: true,
			},
		},
		resolvePardotTrackingManifest
	);

/**
 * Loads Salesforce Account Engagement (Pardot) after marketing consent.
 *
 * @example pardotTracking({ piAId: '123456', piCId: '654321', piDomain: 'go.example.com' });
 * @see https://developer.salesforce.com/docs/marketing/pardot/guide/tracking-and-consent-getting-started.html
 */
export const pardotTracking = function pardotTracking(
	options: PardotTrackingOptions
): Script {
	const category = options?.category ?? 'marketing';
	const skipped = { category, manifest: pardotTrackingManifest };
	const piAId = readId(options?.piAId);
	if (!piAId) {
		return skipMissingId('pardotTracking', 'piAId', skipped);
	}
	const piCId = readId(options.piCId);
	if (!piCId) {
		return skipMissingId('pardotTracking', 'piCId', skipped);
	}
	if (
		![piAId, piCId].every(
			(id) =>
				/^\d+$/u.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0
		)
	) {
		return skipScript(
			'pardotTracking: account and campaign IDs must be positive integers from the tracking snippet',
			skipped
		);
	}
	const mode = options.mode ?? 'consent';
	if (mode !== 'consent' && mode !== 'classic') {
		return skipScript(
			"pardotTracking: mode must be 'consent' or 'classic'",
			skipped
		);
	}
	const domain = readId(
		mode === 'classic'
			? (options.piHostname ?? options.piDomain ?? 'pi.pardot.com')
			: options.piDomain
	)?.toLowerCase();
	if (!domain) {
		return skipMissingId('pardotTracking', 'piDomain', skipped);
	}
	if (!isHostname(domain)) {
		return skipScript(
			'pardotTracking: tracker domain must be a hostname',
			skipped
		);
	}
	return withScriptUrl(
		resolvedManifestToScript(
			resolvePardotTrackingManifest({
				category,
				mode,
				piAId,
				piCId,
				piDomain: domain,
			})
		),
		options.scriptUrl
	);
};
