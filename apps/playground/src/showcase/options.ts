import type { GateReason } from '@inth/policy-packs/gate';

export interface ShowcasePlace {
	id: string;
	label: string;
	territory: string;
	/** Flag emoji shown in pickers and sidebar lists */
	flag: string;
	region: 'Europe' | 'United States' | 'Asia-Pacific & Fallback';
	blurb: string;
	caveat?: string;
	caveatTools?: readonly string[];
}

export const PLACES: readonly ShowcasePlace[] = [
	{
		blurb: 'UK PECR as amended by the Data (Use and Access) Act 2025.',
		caveat:
			'Live preview: first-party statistics stay blocked, because the SDK never registers the banner’s objection switch (a known SDK gap).',
		caveatTools: ['site-stats'],
		flag: '🇬🇧',
		id: 'uk',
		label: 'UK',
		region: 'Europe',
		territory: 'GB',
	},
	{
		blurb:
			'Germany (TDDDG §25 + GDPR): consent before non-essential storage, Reject as easy as Accept.',
		flag: '🇩🇪',
		id: 'germany',
		label: 'Germany',
		region: 'Europe',
		territory: 'DE',
	},
	{
		blurb:
			'The EU cookie rule as Spain implements it (LSSI art 22): consent first, Reject as easy as Accept.',
		flag: '🇪🇸',
		id: 'spain',
		label: 'Spain',
		region: 'Europe',
		territory: 'ES',
	},
	{
		blurb:
			'Tell visitors about cookies and let them refuse (TCA art 45c); no consent banner.',
		flag: '🇨🇭',
		id: 'switzerland',
		label: 'Switzerland',
		region: 'Europe',
		territory: 'CH',
	},
	{
		blurb: 'CCPA / CPRA: opt-out of sale and sharing, GPC honoured.',
		flag: '🇺🇸',
		id: 'california',
		label: 'California',
		region: 'United States',
		territory: 'US-CA',
	},
	{
		blurb:
			'Opt-outs and GPC, consent before sensitive data such as health data, and no sale or targeted ads for a known under-16 (HB 2008).',
		flag: '🇺🇸',
		id: 'oregon',
		label: 'Oregon',
		region: 'United States',
		territory: 'US-OR',
	},
	{
		blurb:
			'Opt-outs and GPC, plus consent before sensitive data such as health data.',
		caveat: 'Not modelled here: Connecticut’s bans for known minors under 18.',
		flag: '🇺🇸',
		id: 'connecticut',
		label: 'Connecticut',
		region: 'United States',
		territory: 'US-CT',
	},
	{
		blurb:
			'No state privacy law in force yet (dated 2028 placeholder in Inspector); federal COPPA only today.',
		flag: '🇺🇸',
		id: 'vermont',
		label: 'Vermont',
		region: 'United States',
		territory: 'US-VT',
	},
	{
		blurb: 'A US state with no privacy law of its own: federal rules only.',
		flag: '🇺🇸',
		id: 'other-us',
		label: 'Wyoming',
		region: 'United States',
		territory: 'US-WY',
	},
	{
		blurb: 'Japan (APPI): no prior cookie banner in this illustrative model.',
		flag: '🇯🇵',
		id: 'japan',
		label: 'Japan',
		region: 'Asia-Pacific & Fallback',
		territory: 'JP',
	},
	{
		blurb:
			'When geo-detection has no territory: Inth’s conservative fallback waits for consent.',
		flag: '🌐',
		id: 'unknown',
		label: 'Unknown location',
		region: 'Asia-Pacific & Fallback',
		territory: 'unknown',
	},
];

export const SHOWCASE_AGES = [
	['unknown', 'Not known'],
	['under-13', 'Under 13'],
	['13-15', '13 to 15'],
	['16-plus', '16 or over'],
] as const;

export interface ToolSet {
	id: string;
	label: string;
	blurb: string;
	keys: readonly string[];
}

export const TOOL_SETS: readonly ToolSet[] = [
	{
		blurb: 'Google Analytics, Meta Pixel, Google Ads, a HubSpot form, YouTube.',
		id: 'marketing',
		keys: [
			'google-analytics',
			'meta-pixel',
			'google-ads',
			'hubspot',
			'youtube',
		],
		label: 'Marketing',
	},
	{
		blurb:
			'Full third-party analytics: Google Analytics with Signals, Hotjar recordings, Microsoft Clarity.',
		id: 'analytics',
		keys: [
			'google-analytics',
			'google-analytics/google-signals',
			'hotjar',
			'microsoft-clarity',
		],
		label: 'Analytics',
	},
	{
		blurb:
			'First-party analytics only: self-hosted, aggregate statistics. Nothing shared.',
		id: 'first-party',
		keys: ['site-stats'],
		label: 'First-party',
	},
	{
		blurb:
			'A health information site: Google Analytics and a symptom checker (a demo that sends a fixed sample to a simulated provider).',
		id: 'health',
		keys: ['google-analytics', 'symptom-checker'],
		label: 'Health',
	},
];

export const REQUIREMENT_WORDS: Record<string, string> = {
	consent: 'Needs consent before it runs',
	exempt: 'Runs; no rule applies',
	none: 'Runs; no rule applies',
	notice: 'Runs once the visitor has seen a notice',
	objectable: 'Runs after a notice; the visitor can object',
	'opt-out': 'Runs; the visitor can opt out',
	prohibited: 'Never runs',
};

export const reasonWords = function reasonWords(
	reason: GateReason | { kind: 'policy-pending' }
): string {
	switch (reason.kind) {
		case 'no-grant':
			return 'Waiting for consent';
		case 'signal-active':
			return 'Blocked: GPC opt-out honoured';
		case 'right-exercised':
			return 'Blocked: the visitor opted out';
		case 'objected':
			return 'Blocked: the visitor objected';
		case 'notice-undelivered':
			return 'Waiting for the notice to be seen';
		case 'objection-route-undelivered':
			return 'Waiting for the objection switch to register';
		case 'prohibited':
			return 'Not allowed';
		case 'policy-pending':
			return 'Loading the policy';
		default:
			return 'Blocked';
	}
};

export const FIRST_LAYER_WORDS: Record<string, string> = {
	choice: 'A banner asking for consent (Accept all, Reject all, Customize)',
	none: 'No banner',
	notice: 'A notice banner',
};
