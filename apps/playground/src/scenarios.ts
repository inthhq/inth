/**
 * The sandbox's scenarios, shared by the page and the mock backend. Each
 * one is a place (or a choice of places), a vendor list declared as data
 * (catalogue services and their optional operations), and what the page
 * reports for GPC. The pack outcome is never written here: the engine
 * computes it from the vendor list (`model/project.ts`).
 */
import type { V3AgeInput } from '@inth/sdk-schema/v3';

import { VERMONT_FROM } from './model/packs';

export type ScenarioId =
	| 'showcase'
	| 'uk-marketing'
	| 'uk-full-analytics'
	| 'uk-first-party'
	| 'us-no-law'
	| 'us-ca'
	| 'us-vt'
	| 'more-places';

export interface PlaceOption {
	territory: string;
	label: string;
}

export interface VendorPreset {
	label: string;
	keys: readonly string[];
}

export interface Scenario {
	id: ScenarioId;
	label: string;
	places: readonly PlaceOption[];
	/** Vendor toggles offered: `service` or `service/operation`. */
	available: readonly string[];
	presets: readonly VendorPreset[];
	/** What the page reports as `navigator.globalPrivacyControl` by default. */
	gpc: boolean;
	summary: string;
	/** Things worth trying, shown on the page. */
	tryThis: readonly string[];
	/** Offer the UK pack's pending loosening (no first-layer notice floor). */
	ukFloorToggle?: boolean;
	/** Also resolve at this instant, to show a dated coverage change. */
	compareAt?: { at: string; label: string };
	/** Driven by the customer showcase, not listed in the developer view's tabs. */
	hidden?: boolean;
}

const MARKETING_SITE = [
	'google-analytics',
	'meta-pixel',
	'google-ads',
	'hubspot',
	'youtube',
] as const;

/** Every tool any showcase tool set uses. */
const ALL_TOOLS = [
	...MARKETING_SITE,
	'google-analytics/google-signals',
	'hotjar',
	'microsoft-clarity',
	'site-stats',
	'symptom-checker',
] as const;

/** A health information site: the symptom checker handles health data. */
export const HEALTH_SITE = ['google-analytics', 'symptom-checker'] as const;

export const SCENARIOS: readonly Scenario[] = [
	{
		available: ALL_TOOLS,
		gpc: false,
		hidden: true,
		id: 'showcase',
		label: 'Showcase',
		places: [
			{ label: 'United Kingdom', territory: 'GB' },
			{ label: 'Germany', territory: 'DE' },
			{ label: 'Spain', territory: 'ES' },
			{ label: 'Switzerland', territory: 'CH' },
			{ label: 'California', territory: 'US-CA' },
			{ label: 'Oregon', territory: 'US-OR' },
			{ label: 'Connecticut', territory: 'US-CT' },
			{ label: 'Vermont', territory: 'US-VT' },
			{ label: 'Wyoming', territory: 'US-WY' },
			{ label: 'Japan', territory: 'JP' },
			{ label: 'Unknown location', territory: 'unknown' },
		],
		presets: [{ keys: MARKETING_SITE, label: 'Marketing site' }],
		summary: 'The customer showcase: a place, a tool set and GPC.',
		tryThis: [],
	},
	{
		available: [
			...MARKETING_SITE,
			'google-ads/remarketing',
			'site-stats',
			'hotjar',
		],
		gpc: false,
		id: 'uk-marketing',
		label: 'UK: marketing site',
		places: [{ label: 'United Kingdom (GB)', territory: 'GB' }],
		presets: [
			{ keys: MARKETING_SITE, label: 'Typical marketing site' },
			{ keys: ['site-stats', 'hubspot'], label: 'Own stats and CRM form only' },
			{ keys: [], label: 'No optional services' },
		],
		summary:
			'GA4, Meta Pixel, Google Ads, a HubSpot form and YouTube embeds. PECR reg. 6 needs consent for each; none meets a Schedule A1 exception, so the banner offers a choice and everything waits.',
		tryThis: [
			'Reject all: every gate stays closed; the HubSpot form call is blocked.',
			'Customize and turn on only YouTube: the video loads, the rest stays blocked.',
			'Swap GA4 for first-party statistics: that service becomes “exempt, objectable”.',
		],
	},
	{
		available: [
			'google-analytics',
			'google-analytics/google-signals',
			'hotjar',
			'microsoft-clarity',
			'site-stats',
		],
		gpc: false,
		id: 'uk-full-analytics',
		label: 'UK: full analytics',
		places: [{ label: 'United Kingdom (GB)', territory: 'GB' }],
		presets: [
			{
				keys: [
					'google-analytics',
					'google-analytics/google-signals',
					'hotjar',
					'microsoft-clarity',
				],
				label: 'GA4 with Signals, Hotjar, Clarity',
			},
			{ keys: ['google-analytics'], label: 'GA4 only, Signals off' },
		],
		summary:
			'Third-party analytics that set cookies and let the vendor reuse data: GA4 with Google Signals (marketing), Hotjar recordings, Microsoft Clarity. Each fails the statistics exception, so nothing runs before consent.',
		tryThis: [
			'Open the operation table: each service lists the statistics exception clauses it fails.',
			'Accept all, then turn Google Signals off in the dialog: GA4 keeps running, its Signals call is blocked.',
		],
	},
	{
		available: [
			'site-stats',
			'fathom-analytics',
			'cloudflare-web-analytics',
			'google-analytics',
		],
		gpc: false,
		id: 'uk-first-party',
		label: 'UK: first-party analytics',
		places: [{ label: 'United Kingdom (GB)', territory: 'GB' }],
		presets: [
			{ keys: ['site-stats'], label: 'Self-hosted statistics' },
			{
				keys: ['fathom-analytics'],
				label: 'Cookieless, reads IP and user agent',
			},
			{
				keys: ['cloudflare-web-analytics'],
				label: 'Cookieless, purpose unproven',
			},
		],
		summary:
			'Self-hosted statistics that meet PECR Sch A1 para 5 (inserted by the Data (Use and Access) Act 2025): no consent, but a notice and a free way to object. The pack keeps a first-layer notice until counsel confirms a settings link is enough.',
		tryThis: [
			'The statistics script runs before any choice; turn the objection switch off and it stops.',
			'Switch the pack release to “link only”: no banner, a persistent Privacy settings link carries the notice.',
			'Try the cookieless presets: reading the IP address and user agent (para 5(2)) or an unproven purpose means consent again.',
		],
		ukFloorToggle: true,
	},
	{
		available: [...MARKETING_SITE, 'site-stats'],
		gpc: true,
		id: 'us-no-law',
		label: 'USA: no state privacy law',
		places: [
			{
				label: 'Wyoming (US-WY): covered, federal pack only',
				territory: 'US-WY',
			},
			{ label: 'US, state unknown (US)', territory: 'US' },
		],
		presets: [{ keys: MARKETING_SITE, label: 'Typical marketing site' }],
		summary:
			'A state with no comprehensive privacy law of its own in the sandbox coverage: only the federal COPPA pack applies, and for an adult or unknown age it asks nothing. GPC is on but no pack binds it.',
		tryThis: [
			'Set the visitor age to “under 13”: COPPA rows ask for a parent, with a separate consent to disclose.',
			'Switch the place to “US, state unknown”: the fallback joins (spec D6), so a choice banner appears.',
		],
	},
	{
		available: [...MARKETING_SITE, 'site-stats', 'google-ads/remarketing'],
		gpc: false,
		id: 'us-ca',
		label: 'California',
		places: [{ label: 'California (US-CA)', territory: 'US-CA' }],
		presets: [
			{ keys: MARKETING_SITE, label: 'Typical marketing site' },
			{ keys: ['site-stats'], label: 'First-party statistics only' },
		],
		summary:
			'CCPA/CPRA: no banner; a Notice at Collection link and a “Your Privacy Choices” link with the CPPA icon. Ad services can be opted out of; GPC is honoured as an opt-out and its status is shown.',
		tryThis: [
			'Turn GPC on: sale and sharing gates close with reason signal-active, and “Opt-Out Request Honored” shows.',
			'Open Your Privacy Choices and opt out: the same gates close as right-exercised.',
			'Set the age to 13–15: selling or sharing now needs the visitor’s opt-in, so a choice banner appears.',
		],
	},
	{
		available: [...MARKETING_SITE, 'site-stats'],
		compareAt: {
			at: '2028-01-02T00:00:00Z',
			label: `From ${VERMONT_FROM.slice(0, 10)} (placeholder rows)`,
		},
		gpc: true,
		id: 'us-vt',
		label: 'Vermont',
		places: [{ label: 'Vermont (US-VT)', territory: 'US-VT' }],
		presets: [{ keys: MARKETING_SITE, label: 'Typical marketing site' }],
		summary:
			'No comprehensive state privacy law in force today, per the research (start date 1 January 2028, no text on file). Today only COPPA applies: unlike California there is no notice at collection, no opt-out link, and GPC binds nothing.',
		tryThis: [
			'Compare with California: same vendors, GPC on, but every gate stays open.',
			'See the 2028 column: a dated coverage entry switches packs on that date; its rows are placeholders.',
		],
	},
	{
		available: [...MARKETING_SITE, 'site-stats', 'symptom-checker'],
		gpc: false,
		id: 'more-places',
		label: 'Germany, Spain, Switzerland, Japan, Oregon, Connecticut',
		places: [
			{ label: 'Germany (DE): TDDDG §25, GDPR', territory: 'DE' },
			{ label: 'Spain (ES): LSSI art 22', territory: 'ES' },
			{ label: 'Switzerland (CH): TCA art 45c', territory: 'CH' },
			{ label: 'Japan (JP): APPI', territory: 'JP' },
			{ label: 'Oregon (US-OR): OCPA, HB 2008', territory: 'US-OR' },
			{ label: 'Connecticut (US-CT): CTDPA', territory: 'US-CT' },
			{ label: 'Unknown location (fallback)', territory: 'unknown' },
		],
		presets: [
			{ keys: MARKETING_SITE, label: 'Typical marketing site' },
			{ keys: HEALTH_SITE, label: 'Health information site' },
			{ keys: ['site-stats'], label: 'First-party statistics only' },
		],
		summary:
			'Four places that each show something the others do not: Spain asks for consent even for first-party statistics (the sandbox pack has no audience-measurement exception; the AEPD allows one under conditions); Switzerland only informs and lets the visitor refuse; Oregon bans sale and targeted ads for a known under-16; Oregon and Connecticut ask for consent before health data, a choice banner in a US state.',
		tryThis: [
			'First-party statistics only: Spain shows a choice banner, Switzerland does not.',
			'Oregon, age 13 to 15: every tool that may sell data or target ads is “not allowed”, and no choice can turn it on. A tool whose catalogue entry does not rule out a sale counts as one, as in California.',
			'Connecticut or Oregon with the health preset: the symptom checker waits for consent; in California it runs.',
		],
	},
];

export const DEFAULT_SCENARIO: ScenarioId = 'uk-marketing';

export const scenarioById = function scenarioById(
	id: string | null | undefined
): Scenario | undefined {
	return SCENARIOS.find((scenario) => scenario.id === id);
};

/** The mock backend's base URL for a scenario. */
export const backendURLFor = (id: ScenarioId): string => `/mock/${id}`;

export type AgeChoice = 'unknown' | 'under-13' | '13-15' | '16-plus';

export const AGE_CHOICES: readonly { id: AgeChoice; label: string }[] = [
	{ id: 'unknown', label: 'Unknown (site sends none)' },
	{ id: 'under-13', label: 'Under 13' },
	{ id: '13-15', label: '13 to 15' },
	{ id: '16-plus', label: '16 or over' },
];

export const ageInput = (age: AgeChoice): V3AgeInput => {
	switch (age) {
		case 'under-13':
			return { below: 13 };
		case '13-15':
			return { atLeast: 13, below: 16 };
		case '16-plus':
			return { atLeast: 16 };
		default:
			return 'unknown';
	}
};

export type Delivery = 'hosted' | 'manifest' | 'offline';

export const DELIVERIES: readonly { id: Delivery; label: string }[] = [
	{ id: 'hosted', label: 'Hosted: /init, /state, /commands' },
	{ id: 'manifest', label: 'Manifest: /manifest and /wording, then /commands' },
	{ id: 'offline', label: 'Offline: manifest bundled, no backend' },
];
