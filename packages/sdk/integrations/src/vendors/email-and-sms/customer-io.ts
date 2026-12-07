import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { ANALYTICS_JS_QUEUE_METHODS } from '../_shared/analytics-js.model';
import { readId, skipMissingId } from '../_shared/required-id.model';
import {
	stripTrailingSlashes,
	trimToUndefined,
	withScriptUrl,
} from '../_shared/script-url.model';

declare global {
	interface Window {
		cioanalytics?: {
			page?: (...args: unknown[]) => unknown;
			reset?: () => unknown;
		};
	}
}

const setupSteps = [
	{ name: 'cioanalytics', type: 'setGlobal', value: [] },
	{
		methods: [...ANALYTICS_JS_QUEUE_METHODS],
		preserveExisting: true,
		returnTarget: true,
		target: 'cioanalytics',
		type: 'defineQueueMethods',
	},
	{
		ifGlobalIsQueue: true,
		path: ['cioanalytics', '_writeKey'],
		type: 'setGlobalPath',
		value: '{{writeKey}}',
	},
	{
		ifGlobalIsQueue: true,
		path: ['cioanalytics', '_cdn'],
		type: 'setGlobalPath',
		value: '{{cdnUrl}}',
	},
	{
		ifGlobalIsQueue: true,
		path: ['cioanalytics', '_loadOptions'],
		type: 'setGlobalPath',
		value: '{{loadOptions}}',
	},
	{
		ifGlobalIsQueue: true,
		path: ['cioanalytics', 'SNIPPET_VERSION'],
		type: 'setGlobalPath',
		value: '4.15.3',
	},
] as const satisfies VendorManifest['install'];

const sendPage = [
	{ global: 'cioanalytics', method: 'page', type: 'callGlobal' },
] as const satisfies VendorManifest['install'];

export const customerIoManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			attributes: { 'data-global-customerio-analytics-key': 'cioanalytics' },
			src: 'https://cdp.customer.io/v1/analytics-js/snippet/{{writeKeyPath}}/analytics.min.js',
			type: 'loadScript',
		},
	],
	onBeforeLoadGranted: setupSteps,
	onConsentDenied: [
		{ global: 'cioanalytics', method: 'reset', type: 'callGlobal' },
	],
	onConsentGranted: sendPage,
	onLoadGranted: sendPage,
	persistAfterConsentRevoked: true,
	vendor: 'customer-io',
	vendorDetails: {
		homepageUrl: 'https://customer.io/',
		legalName: 'Peaberry Software Inc.',
		name: 'Customer.io',
		privacyPolicyUrl: 'https://customer.io/legal/privacy-policy/',
	},
} as const satisfies VendorManifest;

const customerIoEuManifest = {
	...customerIoManifest,
	install: [
		{
			...customerIoManifest.install[0],
			src: 'https://cdp-eu.customer.io/v1/analytics-js/snippet/{{writeKeyPath}}/analytics.min.js',
		},
	],
} as const satisfies VendorManifest;

const regionHosts = {
	eu: 'https://cdp-eu.customer.io',
	us: 'https://cdp.customer.io',
} as const;

export interface CustomerIoOptions {
	/** Public Data Pipelines source write key. */
	writeKey: string;
	/** Region of the Customer.io workspace. @default 'us' */
	region?: 'us' | 'eu';
	/** Loader options. initialPageview is forced off; the helper owns page calls. */
	loadOptions?: Record<string, unknown>;
	/** Consent condition required before loading. @default 'marketing' */
	category?: Script['category'];
	/** HTTP(S) CDN origin for the loader, settings and SDK assets. */
	cdnUrl?: string;
	/** Override only the initial loader URL. Use cdnUrl for a CDN proxy. */
	scriptUrl?: string;
}

export const resolveCustomerIoManifest = function resolveCustomerIoManifest({
	category = 'marketing',
	cdnOrigin,
	loadOptions,
	region = 'us',
	writeKey,
}: Pick<CustomerIoOptions, 'category' | 'loadOptions' | 'region'> & {
	writeKey: string;
	cdnOrigin?: string;
}): ResolvedManifest {
	return getCompiledManifest(
		region === 'eu' ? customerIoEuManifest : customerIoManifest,
		{
			category,
			cdnUrl: cdnOrigin ?? regionHosts[region],
			loadOptions: { ...loadOptions, initialPageview: false },
			writeKey,
			writeKeyPath: encodeURIComponent(writeKey),
		}
	);
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'customerIo',
		{
			region: {
				default: 'us',
				kind: 'enum',
				label: 'Workspace region',
				values: ['us', 'eu'],
			},
			writeKey: {
				example: 'a1b2c3d4e5f6a7b8c9d0',
				kind: 'id',
				label: 'Write key',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
		},
		resolveCustomerIoManifest
	);

const readCdnOrigin = function readCdnOrigin(
	cdnUrl: string | undefined
): string | undefined {
	const value = trimToUndefined(cdnUrl);
	if (value === undefined) {
		return undefined;
	}
	let cdn: URL;
	try {
		cdn = new URL(stripTrailingSlashes(value));
	} catch (error) {
		if (!(error instanceof TypeError)) {
			throw error;
		}
		throw new Error('customerIo: cdnUrl must be an HTTP(S) origin', {
			cause: error,
		});
	}
	if (
		!['https:', 'http:'].includes(cdn.protocol) ||
		cdn.username ||
		cdn.password ||
		cdn.pathname !== '/' ||
		cdn.search ||
		cdn.hash
	) {
		throw new Error('customerIo: cdnUrl must be an HTTP(S) origin');
	}
	return cdn.origin;
};

/**
 * Loads Customer.io once after consent and resets identity on revoke.
 * Keep reloadOnConsentRevoked enabled to stop the running source and any destination SDKs.
 *
 * @example customerIo({ writeKey: 'YOUR_WRITE_KEY', region: 'eu' });
 * @see https://docs.customer.io/integrations/data-in/connections/javascript/in-app/
 */
export const customerIo = function customerIo(
	options: CustomerIoOptions
): Script {
	const writeKey = readId(options?.writeKey);
	if (!writeKey) {
		return skipMissingId('customerIo', 'writeKey', {
			category: options?.category ?? 'marketing',
			manifest: customerIoManifest,
		});
	}
	const region = options.region ?? 'us';
	if (region !== 'us' && region !== 'eu') {
		throw new Error("customerIo: region must be 'us' or 'eu'");
	}
	const cdnOrigin = readCdnOrigin(options.cdnUrl);
	const script = resolvedManifestToScript(
		resolveCustomerIoManifest({
			category: options.category,
			cdnOrigin,
			loadOptions: options.loadOptions,
			region,
			writeKey,
		})
	);
	return withScriptUrl(
		script,
		trimToUndefined(options.scriptUrl) ??
			(cdnOrigin &&
				`${cdnOrigin}/v1/analytics-js/snippet/${encodeURIComponent(writeKey)}/analytics.min.js`)
	);
};
