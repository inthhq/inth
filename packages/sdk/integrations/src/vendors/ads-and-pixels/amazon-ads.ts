import type { Script, ScriptCallbackInfo } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { createScriptReuse } from '../_shared/create-script-reuse';
import { readId, skipMissingId } from '../_shared/required-id.model';
import {
	resolveScriptUrl,
	trimToUndefined,
	withScriptUrl,
} from '../_shared/script-url.model';

export type AmazonAdsQueueEntry = [args: IArguments, timestamp: number];

export interface AmazonAdsFunction {
	(...args: unknown[]): void;
	q?: AmazonAdsQueueEntry[];
	version?: string;
}

export interface AmazonAdsConsent {
	countryCode: string;
	enableAdStorage: boolean;
	enableUserData: boolean;
	ipAddress?: string;
	gpp?: string;
}

declare global {
	interface Window {
		amzn?: AmazonAdsFunction;
		amznConsent?: (consent: AmazonAdsConsent) => void;
	}
}

export interface AmazonAdsTagOptions {
	/** Tag ID from the Amazon Ads console. */
	tagId: string;
	/** Region of the Amazon advertising account. @default 'NA' */
	region?: 'NA' | 'EU';
	/** Send one PageView after the tag is initialized. @default true */
	trackPageView?: boolean;
	/** Attributes passed to the initial PageView event. */
	pageViewAttributes?: Record<string, unknown>;
	/** Actual visitor country (ISO 3166-1 alpha-2). Enables the optional ACS helper (npm-only). */
	countryCode?: string;
	/** Visitor IP address forwarded to ACS only when countryCode is supplied. */
	ipAddress?: string;
	/** Existing IAB GPP string forwarded to ACS. */
	gpp?: string;
	/** Override the main amzn.js URL. */
	scriptUrl?: string;
	/** Override the optional amzn-consent.js URL. */
	consentScriptUrl?: string;
}

const amazonAdsBootstrap = [
	{
		ifUndefined: true,
		name: 'amzn',
		properties: { version: '0.0' },
		queue: { property: 'q' },
		queueFormat: 'timestampedArguments',
		type: 'defineStubFunction',
	},
] as const satisfies VendorManifest['install'];

const amazonAdsInitSteps = [
	{ args: ['setRegion', '{{region}}'], global: 'amzn', type: 'callGlobal' },
	{ args: ['addTag', '{{tagId}}'], global: 'amzn', type: 'callGlobal' },
] as const satisfies VendorManifest['install'];

const amazonAdsBaseManifest = {
	...vendorManifestContract,
	bootstrap: [...amazonAdsBootstrap],
	category: 'marketing',
	install: [
		{
			async: true,
			src: 'https://c.amazon-adsystem.com/aat/amzn.js',
			type: 'loadScript',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'amazon-ads',
	vendorDetails: {
		homepageUrl: 'https://advertising.amazon.com/',
		legalName: 'Amazon Advertising LLC',
		name: 'Amazon Ads',
		privacyPolicyUrl:
			'https://www.amazon.com/gp/help/customer/display.html?nodeId=GX7NJQ4ZB8MHFRNJ',
	},
} satisfies VendorManifest;

export const amazonAdsTagManifest = {
	...amazonAdsBaseManifest,
	onBeforeLoadGranted: [
		...amazonAdsInitSteps,
		{
			args: ['trackEvent', 'PageView', '{{pageViewAttributes}}'],
			global: 'amzn',
			type: 'callGlobal',
		},
	],
} satisfies VendorManifest;

const amazonAdsNoPageViewManifest = {
	...amazonAdsBaseManifest,
	onBeforeLoadGranted: [...amazonAdsInitSteps],
} satisfies VendorManifest;

export const resolveAmazonAdsTagManifest =
	function resolveAmazonAdsTagManifest({
		pageViewAttributes = {},
		region = 'NA',
		tagId,
		trackPageView = true,
	}: Pick<
		AmazonAdsTagOptions,
		'pageViewAttributes' | 'region' | 'tagId' | 'trackPageView'
	>): ResolvedManifest {
		return getCompiledManifest(
			trackPageView ? amazonAdsTagManifest : amazonAdsNoPageViewManifest,
			{
				pageViewAttributes,
				region,
				tagId,
			}
		);
	};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'amazonAdsTag',
		{
			region: {
				default: 'NA',
				kind: 'enum',
				label: 'Amazon Ads region',
				values: ['NA', 'EU'],
			},
			tagId: {
				example: '00000000-0000-0000-0000-000000000000',
				kind: 'id',
				label: 'Tag ID',
				pattern: '^[A-Za-z0-9_-]{1,64}$',
				required: true,
			},
			trackPageView: {
				default: true,
				kind: 'boolean',
				label: 'Send initial PageView event',
			},
		},
		resolveAmazonAdsTagManifest
	);

const withAcsHelper = function withAcsHelper(
	base: Script,
	options: AmazonAdsTagOptions,
	countryCode: string
): Script {
	let allowed = false;
	let disposed = false;
	let initialized = false;
	let helperElement: HTMLScriptElement | undefined;
	let onHelperLoad: (() => void) | undefined;
	const consentUrl = resolveScriptUrl(
		options.consentScriptUrl,
		'https://c.amazon-adsystem.com/aat/amzn-consent.js'
	);

	const sendConsent = (permitted: boolean): void => {
		if (typeof window.amznConsent !== 'function') {
			return;
		}
		const payload: AmazonAdsConsent = {
			countryCode,
			enableAdStorage: permitted,
			enableUserData: permitted,
		};
		if (options.ipAddress !== undefined) {
			payload.ipAddress = options.ipAddress;
		}
		if (options.gpp !== undefined) {
			payload.gpp = options.gpp;
		}
		window.amznConsent(payload);
	};

	const initTag = (): void => {
		if (initialized || typeof window.amzn !== 'function') {
			return;
		}
		window.amzn('setRegion', options.region ?? 'NA');
		window.amzn('addTag', options.tagId);
		if (options.trackPageView !== false) {
			window.amzn('trackEvent', 'PageView', options.pageViewAttributes ?? {});
		}
		initialized = true;
	};

	const ensureHelper = (info: ScriptCallbackInfo): void => {
		if (typeof window.amznConsent === 'function') {
			sendConsent(allowed);
			if (allowed) {
				initTag();
			}
			return;
		}
		if (helperElement?.isConnected) {
			return;
		}
		const script = document.createElement('script');
		script.async = true;
		script.src = consentUrl;
		if (info.element?.nonce) {
			script.nonce = info.element.nonce;
		}
		const handleLoad = (): void => {
			if (disposed) {
				return;
			}
			sendConsent(allowed);
			if (allowed) {
				initTag();
			}
		};
		onHelperLoad = handleLoad;
		script.addEventListener('load', handleLoad, { once: true });
		helperElement = script;
		document.head.appendChild(script);
	};

	const { serverStart: _serverStart, ...rest } = base;
	return {
		...rest,
		// oxlint-disable-next-line integrations/no-vendor-callbacks -- npm-only: optional ACS consent helper script
		onBeforeLoad(info) {
			disposed = false;
			allowed = info.hasConsent;
			if (!window.amzn) {
				const pending: AmazonAdsQueueEntry[] = [];
				const queue: AmazonAdsFunction = function queue() {
					// oxlint-disable-next-line prefer-rest-params -- Match Amazon's arguments-and-timestamp queue.
					pending.push([arguments, Date.now()]);
				};
				queue.q = pending;
				queue.version = '0.0';
				window.amzn = queue;
			}
			if (allowed) {
				ensureHelper(info);
			}
		},
		onConsentChange(info) {
			allowed = info.hasConsent;
			if (allowed) {
				ensureHelper(info);
			} else {
				sendConsent(false);
			}
		},
		onDispose() {
			disposed = true;
			if (allowed) {
				allowed = false;
				sendConsent(false);
			}
			if (helperElement && onHelperLoad) {
				helperElement.removeEventListener('load', onHelperLoad);
			}
			onHelperLoad = undefined;
			helperElement?.remove();
			helperElement = undefined;
		},
	};
};

const reuseAcsAmazonAds = createScriptReuse<
	AmazonAdsTagOptions & { countryCode: string; tagId: string }
>();

/**
 * Loads the Amazon Ads tag after marketing consent and queues region, tag and
 * optional PageView setup.
 * Keep reloadOnConsentRevoked enabled. Amazon provides no shutdown API.
 *
 * @example amazonAdsTag({ region: 'EU', tagId: 'YOUR_TAG_ID' });
 * @see https://advertising.amazon.com/
 */
export const amazonAdsTag = function amazonAdsTag(
	options: AmazonAdsTagOptions
): Script {
	const tagId = readId(options?.tagId);
	if (!tagId) {
		return skipMissingId('amazonAdsTag', 'tagId', {
			category: 'marketing',
			manifest: amazonAdsTagManifest,
		});
	}
	const buildBase = (config: AmazonAdsTagOptions & { tagId: string }) =>
		withScriptUrl(
			resolvedManifestToScript(
				resolveAmazonAdsTagManifest({
					pageViewAttributes: config.pageViewAttributes,
					region: config.region,
					tagId: config.tagId,
					trackPageView: config.trackPageView,
				})
			),
			config.scriptUrl
		);
	const countryCode = trimToUndefined(options.countryCode)?.toUpperCase();
	if (!countryCode) {
		return buildBase({ ...options, tagId });
	}
	return reuseAcsAmazonAds({ ...options, countryCode, tagId }, (saved) =>
		withAcsHelper(buildBase(saved), saved, saved.countryCode)
	);
};
