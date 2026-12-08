import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import type { IntegrationConsentCondition } from '../../registry';
import { defineRemote } from '../../remote-define';
import { getCompiledManifest } from '../../resolve-manifest';
import { vendorManifestContract } from '../../vendor-manifest.model';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import {
	resolveRemoteCategory,
	withExplicitConsentCategories,
} from '../_shared/remote-options';
import { readId, skipMissingId } from '../_shared/required-id.model';
import { trimToUndefined, withScriptUrl } from '../_shared/script-url.model';

interface HubSpotCommandQueue {
	push: (command: unknown[]) => unknown;
}

declare global {
	interface Window {
		_hsp?: HubSpotCommandQueue;
		_hsq?: HubSpotCommandQueue;
		disableHubSpotCookieBanner?: boolean;
		hsConversationsSettings?: Record<string, unknown> & {
			loadImmediately?: boolean;
		};
	}
}

const PORTAL_ID_PATTERN = /^\d+$/u;
const REGION_PATTERN = /^[a-z]{2}\d+$/u;

const HUBSPOT_CONSENT_MAPPING: Record<string, string[]> = {
	analytics: ['analytics'],
	functionality: ['functionality'],
	marketing: ['advertisement'],
};

const hubspotBootstrap = [
	{
		ifUndefined: false,
		name: 'disableHubSpotCookieBanner',
		type: 'setGlobal',
		value: true,
	},
	{ ifUndefined: true, name: '_hsp', type: 'setGlobal', value: [] },
	{ ifUndefined: true, name: '_hsq', type: 'setGlobal', value: [] },
] as const satisfies VendorManifest['install'];

const hubspotDisableChatSteps = [
	{
		ifUndefined: true,
		name: 'hsConversationsSettings',
		type: 'setGlobal',
		value: { loadImmediately: false },
	},
	{
		path: ['hsConversationsSettings', 'loadImmediately'],
		type: 'setGlobalPath',
		value: false,
	},
] as const satisfies VendorManifest['install'];

const hubspotBaseManifest = {
	...vendorManifestContract,
	bootstrap: [...hubspotBootstrap],
	category: '{{category}}',
	consentMapping: HUBSPOT_CONSENT_MAPPING,
	consentSignal: 'hubspot',
	onConsentDenied: [
		{
			args: [['revokeCookieConsent']],
			global: '_hsp',
			method: 'push',
			type: 'callGlobal',
		},
	],
	persistAfterConsentRevoked: true,
	vendor: 'hubspot',
	vendorDetails: {
		homepageUrl: 'https://www.hubspot.com/',
		legalName: 'HubSpot, Inc.',
		name: 'HubSpot',
		privacyPolicyUrl: 'https://legal.hubspot.com/privacy-policy',
	},
} satisfies Omit<VendorManifest, 'install'>;

export const hubspotManifest = {
	...hubspotBaseManifest,
	install: [
		...hubspotDisableChatSteps,
		{
			async: true,
			attributes: { id: 'hs-script-loader' },
			defer: true,
			src: 'https://js.hs-scripts.com/{{portalId}}.js',
			type: 'loadScript',
		},
	],
} satisfies VendorManifest;

const regionalManifests = {
	eu1: {
		...hubspotBaseManifest,
		install: [
			...hubspotDisableChatSteps,
			{
				async: true,
				attributes: { id: 'hs-script-loader' },
				defer: true,
				src: 'https://js-eu1.hs-scripts.com/{{portalId}}.js',
				type: 'loadScript',
			},
		],
	},
	na1: {
		...hubspotBaseManifest,
		install: [
			...hubspotDisableChatSteps,
			{
				async: true,
				attributes: { id: 'hs-script-loader' },
				defer: true,
				src: 'https://js-na1.hs-scripts.com/{{portalId}}.js',
				type: 'loadScript',
			},
		],
	},
	na2: {
		...hubspotBaseManifest,
		install: [
			...hubspotDisableChatSteps,
			{
				async: true,
				attributes: { id: 'hs-script-loader' },
				defer: true,
				src: 'https://js-na2.hs-scripts.com/{{portalId}}.js',
				type: 'loadScript',
			},
		],
	},
} satisfies Record<string, VendorManifest>;

type HubSpotRegion = keyof typeof regionalManifests;

const isListedRegion = (region: string | undefined): region is HubSpotRegion =>
	region !== undefined && Object.hasOwn(regionalManifests, region);

export interface HubSpotOptions {
	/** Consent condition for the loader. @default 'marketing' */
	category?: IntegrationConsentCondition;
	/** Allow HubSpot Conversations chat to load. @default false */
	chat?: boolean;
	/** Custom mapping from Inth consent categories to HubSpot consent flags. */
	consentMapping?: Record<string, string[]>;
	/** CSP nonce for the loader script element. */
	nonce?: string;
	/** Public numeric Hub ID from the tracking code's script filename. */
	portalId: string | number;
	/** Lowercase region code from the tracking snippet, such as `na1` or `eu1`. */
	region?: string;
	/** Custom or proxied loader URL. */
	scriptUrl?: string;
}

export const resolveHubSpotManifest = function resolveHubSpotManifest({
	category = 'marketing',
	chat = false,
	consentMapping,
	portalId,
	region = 'none',
}: {
	category?: IntegrationConsentCondition;
	chat?: boolean;
	consentMapping?: Record<string, string[]>;
	portalId: string;
	region?: HubSpotRegion | 'none';
}): ResolvedManifest {
	const normalizedPortalId = portalId.replace(/^0+(?=\d)/u, '');
	const base = region === 'none' ? hubspotManifest : regionalManifests[region];
	const loadStep = base.install.at(-1);
	const withChat: VendorManifest =
		chat && loadStep ? { ...base, install: [loadStep] } : base;
	const manifest: VendorManifest =
		consentMapping === undefined ? withChat : { ...withChat, consentMapping };
	return getCompiledManifest(manifest, {
		category,
		portalId: normalizedPortalId,
	});
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'hubspot',
		{
			category: {
				default: 'marketing',
				kind: 'enum',
				label: 'Consent category',
				values: [
					'marketing',
					'analytics',
					'analytics-and-marketing',
					'functionality',
				],
			},
			chat: {
				default: false,
				kind: 'boolean',
				label: 'Allow HubSpot chat widget',
			},
			portalId: {
				example: '123456',
				kind: 'id',
				label: 'Hub ID',
				pattern: '^[0-9]{1,20}$',
				required: true,
			},
			region: {
				default: 'none',
				kind: 'enum',
				label: 'Region in the tracking code host (js-<region>.hs-scripts.com)',
				values: ['none', 'na1', 'na2', 'eu1'],
			},
		},
		(options) =>
			resolveHubSpotManifest({
				...options,
				category: resolveRemoteCategory(options.category),
			})
	);

/**
 * Loads HubSpot after marketing consent, disables HubSpot's built-in banner,
 * and forwards Inth consent categories through `_hsp`.
 *
 * Withdrawing the loader's category calls `revokeCookieConsent`; withdrawing
 * `analytics` or `functionality` alone sends an updated `setHubSpotConsent`
 * payload. Keep Inth's default reload on revocation enabled to stop running
 * HubSpot child scripts.
 *
 * @example hubspot({ chat: true, portalId: '123456', region: 'eu1' });
 * @see https://developers.hubspot.com/docs/api/events/cookie-banner
 */
export const hubspot = function hubspot(options: HubSpotOptions): Script {
	const category = options?.category ?? 'marketing';
	const rawPortalId = readId(options?.portalId);
	if (rawPortalId === undefined || !PORTAL_ID_PATTERN.test(rawPortalId)) {
		return skipMissingId('hubspot', 'portalId', {
			category: category as NonNullable<Script['category']>,
			manifest: hubspotManifest,
		});
	}
	const portalId = rawPortalId.replace(/^0+(?=\d)/u, '');
	const chat = options.chat === true;
	const { region } = options;
	let scriptUrl = trimToUndefined(options.scriptUrl);
	if (
		scriptUrl === undefined &&
		region !== undefined &&
		!isListedRegion(region)
	) {
		if (REGION_PATTERN.test(region)) {
			scriptUrl = `https://js-${region}.hs-scripts.com/${portalId}.js`;
		} else {
			console.error(
				'hubspot: invalid region. Using https://js.hs-scripts.com.'
			);
		}
	}
	const base = withExplicitConsentCategories(
		withScriptUrl(
			resolvedManifestToScript(
				resolveHubSpotManifest({
					category,
					chat,
					consentMapping: options.consentMapping,
					portalId,
					region: isListedRegion(region) ? region : 'none',
				})
			),
			scriptUrl
		),
		options.consentMapping
	);
	const nonce = trimToUndefined(options.nonce);
	return nonce ? { ...base, nonce } : base;
};
