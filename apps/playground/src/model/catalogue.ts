/**
 * The sandbox's service catalogue: the neutral facts the engine reads for
 * each vendor product. ILLUSTRATIVE. The values follow the fact tuples in
 * the research's catalogue table (`impl/scripts-catalogue.md` §4), but
 * most of them are only "assumed" there, and a real catalogue publishes an
 * assumed value as unknown (§2.4). Nothing here has been verified against
 * vendor terms or reviewed by counsel.
 *
 * `profiling` and `dataCategories` on every entry are sandbox assumptions,
 * not research: they are declared so the Oregon, Connecticut and Swiss rows
 * resolve on known facts instead of treating an unknown as a match.
 *
 * Catalogue facts are trusted (spec D3), so they can open an exception;
 * facts a project declares on its own services can only tighten.
 */
import type { Catalogue, CatalogueEntry } from '@inth/policy-packs/artifact';
import type { Purpose, Vendor } from '@inth/policy-packs/types';

/** How the sandbox page shows a service working, so its gate is visible. */
export type DemoResource =
	| { kind: 'script'; label: string }
	| { kind: 'iframe'; label: string }
	| { kind: 'beacon'; label: string; operation?: string };

export interface CatalogueOperationInfo {
	id: string;
	label: string;
	purpose: Purpose;
	/** Shown under the toggle: what turning it on means. */
	note: string;
}

export interface ServiceInfo {
	entry: CatalogueEntry;
	vendor: Vendor;
	label: string;
	/** One line on what the service is and the facts that matter most. */
	summary: string;
	/** Where the facts come from in the research, and how sure they are. */
	evidence: string;
	operations: readonly CatalogueOperationInfo[];
	resources: readonly DemoResource[];
}

const vendor = (id: string, name: string, legalName = name): Vendor => ({
	id,
	legalName,
	name,
	privacyPolicyUrl: `https://example.test/${id}/privacy`,
});

const GOOGLE = vendor('google', 'Google', 'Google LLC');

/** Ad platform facts: the `y y xctx ? y oth y y y` tuple of §4.1. */
const AD_PLATFORM = {
	accessesDevice: true,
	adTargeting: 'cross-context',
	collectsEmittedInfo: true,
	crossSite: true,
	dataCategories: [],
	individualTracking: true,
	infersCharacteristics: true,
	onwardTransfer: 'other',
	profiling: 'ordinary',
	recipientWillAcquireAsPersonalData: true,
	usesDataForOwnPurposes: true,
} as const;

export const SERVICES = {
	'cloudflare-web-analytics': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: false,
				crossSite: false,
				dataCategories: [],
				individualTracking: false,
				infersCharacteristics: false,
				profiling: 'none',
				trackerLifetime: 'P0D',
			},
			id: 'cloudflare-web-analytics',
			purpose: 'measurement',
			vendor: 'cloudflare',
		},
		evidence:
			'scripts-catalogue.md §4.2 (partly verified: no client-side state, no fingerprinting). soleServiceImprovement and onwardTransfer are unknown there.',
		label: 'Cloudflare Web Analytics',
		operations: [],
		resources: [{ kind: 'script', label: 'beacon.min.js' }],
		summary:
			'Cookieless page counts. The catalogue has no proof yet that its sole purpose is improving the site, so it cannot use an exception.',
		vendor: vendor('cloudflare', 'Cloudflare', 'Cloudflare, Inc.'),
	},
	'fathom-analytics': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				crossSite: false,
				dataCategories: [],
				individualTracking: false,
				infersCharacteristics: false,
				profiling: 'none',
				recipientWillAcquireAsPersonalData: false,
				usesDataForOwnPurposes: false,
			},
			id: 'fathom-analytics',
			purpose: 'measurement',
			vendor: 'fathom',
		},
		evidence:
			'scripts-catalogue.md §4.2 (partly verified: processor, no cookies, keeps IP address and user agent up to 24 h, so collectsEmittedInfo is true).',
		label: 'Fathom Analytics',
		operations: [],
		resources: [{ kind: 'script', label: 'script.js' }],
		summary:
			'Cookieless, but counts visitors from the IP address and user agent the browser sends (information the device emits).',
		vendor: vendor('fathom', 'Fathom Analytics', 'Conva Ventures Inc.'),
	},
	'google-ads': {
		entry: {
			facts: AD_PLATFORM,
			id: 'google-ads',
			operations: {
				'enhanced-conversions': { purpose: 'marketing' },
				remarketing: { purpose: 'marketing' },
			},
			purpose: 'marketing',
			vendor: 'google',
		},
		evidence: 'scripts-catalogue.md §4.2 google-ads row (assumed).',
		label: 'Google Ads',
		operations: [
			{
				id: 'remarketing',
				label: 'Remarketing audiences',
				note: 'Adds visitors to audiences for ads on other sites.',
				purpose: 'marketing',
			},
		],
		resources: [{ kind: 'script', label: 'gtag.js (AW-)' }],
		summary:
			'Conversion tracking and ads across other sites: cross-context ad targeting, data passed on to Google.',
		vendor: GOOGLE,
	},
	'google-analytics': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				crossSite: false,
				dataCategories: [],
				individualTracking: true,
				profiling: 'ordinary',
				trackerLifetime: 'P2Y',
				usesDataForOwnPurposes: true,
			},
			id: 'google-analytics',
			operations: {
				'google-signals': {
					facts: {
						adTargeting: 'cross-context',
						crossSite: true,
						infersCharacteristics: true,
						recipientWillAcquireAsPersonalData: true,
					},
					purpose: 'marketing',
				},
			},
			purpose: 'measurement',
			vendor: 'google',
		},
		evidence:
			'scripts-catalogue.md §2.5 and §4.2 (partly verified: data sharing on by default, `_ga` cookie for 2 years; Google Signals facts from the enforced option).',
		label: 'Google Analytics 4',
		operations: [
			{
				id: 'google-signals',
				label: 'Google Signals',
				note: 'Links visits to signed-in Google accounts for ads and demographics (marketing, cross-site).',
				purpose: 'marketing',
			},
		],
		resources: [
			{ kind: 'script', label: 'gtag.js (G-)' },
			{
				kind: 'beacon',
				label: 'Signals collect call',
				operation: 'google-signals',
			},
		],
		summary:
			'Third-party analytics with a 2-year cookie. Google may use the data for its own purposes (data sharing on).',
		vendor: GOOGLE,
	},
	hotjar: {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				crossSite: false,
				dataCategories: [],
				individualTracking: true,
				profiling: 'none',
				usesDataForOwnPurposes: true,
			},
			id: 'hotjar',
			purpose: 'measurement',
			vendor: 'hotjar',
		},
		evidence:
			'scripts-catalogue.md §4.2 (partly verified: processor, but Contentsquare may act as controller for benchmarking).',
		label: 'Hotjar',
		operations: [],
		resources: [{ kind: 'script', label: 'hotjar.js' }],
		summary:
			'Heatmaps and session recordings of individual visitors; the vendor may reuse data.',
		vendor: vendor('hotjar', 'Hotjar', 'Hotjar Ltd'),
	},
	hubspot: {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				dataCategories: [],
				individualTracking: true,
				profiling: 'ordinary',
				recipientWillAcquireAsPersonalData: true,
			},
			id: 'hubspot',
			purpose: 'marketing',
			vendor: 'hubspot',
		},
		evidence: 'scripts-catalogue.md §4.2 hubspot row (assumed).',
		label: 'HubSpot CRM forms',
		operations: [],
		resources: [{ kind: 'beacon', label: 'Form submission to the CRM' }],
		summary:
			'Tracks known contacts and sends form submissions to the CRM, which matches them to its records.',
		vendor: vendor('hubspot', 'HubSpot', 'HubSpot, Inc.'),
	},
	'meta-pixel': {
		entry: {
			facts: AD_PLATFORM,
			id: 'meta-pixel',
			operations: { 'advanced-matching': { purpose: 'marketing' } },
			purpose: 'marketing',
			vendor: 'meta',
		},
		evidence:
			'scripts-catalogue.md §4.1 (partly verified: joint controller for collection).',
		label: 'Meta Pixel',
		operations: [],
		resources: [{ kind: 'script', label: 'fbevents.js' }],
		summary:
			'Ad measurement and audiences across sites; Meta matches the data to its own accounts.',
		vendor: vendor('meta', 'Meta', 'Meta Platforms, Inc.'),
	},
	'microsoft-clarity': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				crossSite: false,
				dataCategories: [],
				individualTracking: true,
				profiling: 'none',
				usesDataForOwnPurposes: true,
			},
			id: 'microsoft-clarity',
			purpose: 'measurement',
			vendor: 'microsoft',
		},
		evidence:
			'scripts-catalogue.md §4.2 (partly verified: consent API; own-use wording from Microsoft sample disclosure).',
		label: 'Microsoft Clarity',
		operations: [],
		resources: [{ kind: 'script', label: 'clarity.js' }],
		summary:
			'Session replay and heatmaps; Microsoft may use the data for its own products.',
		vendor: vendor('microsoft', 'Microsoft', 'Microsoft Corporation'),
	},
	'site-stats': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				aggregateOnly: true,
				collectsEmittedInfo: false,
				crossSite: false,
				dataCategories: [],
				individualTracking: false,
				infersCharacteristics: false,
				onwardTransfer: 'none',
				profiling: 'none',
				recipientWillAcquireAsPersonalData: false,
				soleServiceImprovement: true,
				usesDataForOwnPurposes: false,
				valueExchange: 'none',
			},
			id: 'site-stats',
			purpose: 'measurement',
			vendor: 'site',
		},
		evidence:
			'Sandbox-only entry. Assumes a counsel-reviewed catalogue proves soleServiceImprovement, collectsEmittedInfo: false and onwardTransfer: none (needed for UK PECR Sch A1 para 5; spec §9 question C1). No real product has these values verified in the research.',
		label: 'First-party statistics (self-hosted)',
		operations: [],
		resources: [{ kind: 'script', label: 'stats.js (own server)' }],
		summary:
			'Self-hosted, aggregate page statistics used only to improve the site: one first-party cookie, nothing sent to anyone else, no IP address or user-agent fingerprint.',
		vendor: vendor('site', 'This site', 'Acme Outdoor Ltd'),
	},
	'symptom-checker': {
		entry: {
			facts: {
				accessesDevice: true,
				adTargeting: 'none',
				collectsEmittedInfo: true,
				crossSite: false,
				dataCategories: ['health'],
				individualTracking: true,
				profiling: 'none',
				// A service provider answering for the site, not a third party
				// collecting for itself (sandbox assumption)
				recipientWillAcquireAsPersonalData: false,
				sensitiveUsePurpose: 'requested-goods-or-services',
				usesDataForOwnPurposes: false,
				valueExchange: 'none',
			},
			id: 'symptom-checker',
			purpose: 'functionality',
			vendor: 'example-health',
		},
		evidence:
			'Not in the research catalogue table; a sandbox-only service so the health use case has a tool that handles health data. Facts are invented for the demo.',
		label: 'Symptom checker',
		operations: [],
		resources: [{ kind: 'beacon', label: 'Symptoms sent to the provider' }],
		summary:
			'An embedded symptom checker from a health provider: the visitor types symptoms, the provider receives them.',
		vendor: vendor(
			'example-health',
			'Example Health Widgets',
			'Example Health Widgets Ltd'
		),
	},
	youtube: {
		entry: {
			facts: {
				accessesDevice: true,
				collectsEmittedInfo: true,
				crossSite: true,
				dataCategories: [],
				individualTracking: true,
				profiling: 'ordinary',
				usesDataForOwnPurposes: true,
			},
			id: 'youtube',
			purpose: 'functionality',
			vendor: 'google',
		},
		evidence:
			'Not in the research catalogue table; sandbox-only facts. ICO guidance (research/industry.md): embedded video should set nothing until play.',
		label: 'YouTube embeds',
		operations: [],
		resources: [{ kind: 'iframe', label: 'Product video' }],
		summary:
			'Embedded player from youtube.com: sets Google cookies and reads the device on page load.',
		vendor: GOOGLE,
	},
} satisfies Record<string, ServiceInfo>;

export type ServiceId = keyof typeof SERVICES;

export const SERVICE_IDS = Object.keys(SERVICES) as ServiceId[];

export const serviceInfo = (id: string): ServiceInfo | undefined =>
	// Own entries only: `toString` and friends are not services
	Object.hasOwn(SERVICES, id)
		? (SERVICES as Record<string, ServiceInfo>)[id]
		: undefined;

export const CATALOGUE: Catalogue = {
	entries: Object.fromEntries(
		Object.entries(SERVICES).map(([id, info]) => [id, info.entry])
	),
};
