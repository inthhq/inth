/**
 * More places for the sandbox: Spain (the EU rule as Spain implements it),
 * Switzerland, Oregon and Connecticut. ILLUSTRATIVE, like `packs.ts`:
 * counsel has not reviewed any of it. Each place was picked because a
 * visitor sees something the existing places do not show (council review,
 * 25 November 2026). The rows follow the jurisdiction matrix
 * (`~/inth-context/policy-packs-v2/jurisdictions/matrix.md`, revision 8),
 * except what the README lists as not modelled: Spain's age-14 range and
 * consent period, Connecticut's bans for known minors under 18, Oregon's
 * ban on selling precise location, and Switzerland's recognised exceptions
 * beyond strictly necessary.
 *
 * Every source says whether the compliance factory holds the official text
 * (checked on 25 November 2026 with the Backoffice factory tools). "Text on
 * file" names the factory's law address; "no text on file" means the
 * factory knows the address but holds no text, so the row rests on the
 * matrix review only.
 */
import type { Pack, PackSource } from '@inth/policies/types';

const display = (title: string, summary: string): Pack['display'] => ({
	en: { summary, title },
});

const source = (
	force: PackSource['force'],
	uri: string,
	locator: string
): PackSource => ({ force, locator, uri });

const ON_FILE = 'official text on file in the compliance factory';
const NOT_ON_FILE = 'no official text in the compliance factory yet';

/** Germany TDDDG §25 (formerly TTDSG) in force. */
const TDDDG_FROM = '2021-12-01T00:00:00Z';
/** Japan APPI amended act in force. */
const APPI_FROM = '2022-04-01T00:00:00Z';
/** ePrivacy Art 5(3) as LSSI art 22(2) implements it: consent unless strictly necessary. */
const LSSI_FROM = '2014-05-11T00:00:00Z';
/** Swiss revised FADP in force. */
const FADP_FROM = '2023-09-01T00:00:00Z';
/** Oregon HB 2008 (2025): bans for known under-16s from 1 January 2026. */
const OCPA_FROM = '2024-07-01T00:00:00Z';
const OREGON_MINORS_FROM = '2026-01-01T00:00:00Z';
const CTDPA_FROM = '2023-07-01T00:00:00Z';

/** The data categories the US state packs treat as sensitive. */
const SENSITIVE = [
	'sensitive',
	'health',
	'biometric',
	'precise-location',
] as const;

const deviceAccess = {
	activity: 'device-access' as const,
	display: display(
		'Stores or reads on the device',
		'Client-side code that stores or reads information on the device.'
	),
	id: 'stores-or-reads',
	when: [{ fact: 'accessesDevice' as const, is: true }],
};

/**
 * Spain: LSSI art 22(2), which implements ePrivacy Art 5(3). The AEPD's
 * cookie guide asks for Reject on the first layer with the same weight as
 * Accept; that is guidance, cited separately from the statute.
 */
export const esLssi: Pack = {
	activities: {
		'device-access': {
			default: 'consent',
			display: display(
				'Storage and access needs consent',
				'Storing or reading information on the device needs consent unless it is strictly necessary for a service the person asked for.'
			),
			exceptions: [
				{
					display: display(
						'Strictly necessary',
						'Strictly necessary to provide a service the person expressly asked for (LSSI art 22(2), second paragraph).'
					),
					id: 'strictly-necessary',
					requirement: 'exempt',
					sources: ['lssi-22'],
					when: [{ fact: 'purpose', in: ['necessary'] }],
				},
			],
			id: 'storage-and-access',
			sources: ['lssi-22', 'eprivacy-5-3'],
		},
	},
	appliesTo: ['ES'],
	display: display(
		'Spain (LSSI art 22, EU ePrivacy)',
		'The EU cookie rule as Spain implements it: consent before storage or access, Reject as easy as Accept.'
	),
	effective: { from: LSSI_FROM },
	id: 'es-lssi',
	interpretations: [{ ...deviceAccess, sources: ['lssi-22'] }],
	kind: 'authority',
	rights: [],
	schema: 2,
	settings: [
		{
			display: display(
				'Reject as easy as accept',
				'Reject all on the first layer with the same weight as Accept all.'
			),
			id: 'equal-choice',
			sources: ['aepd-cookies'],
			value: { equalProminence: true, rejectOnFirstLayer: true },
		},
	],
	sources: {
		'aepd-cookies': source(
			'guidance',
			'https://www.aepd.es/guias/guia-cookies.pdf',
			'AEPD, Guía sobre el uso de las cookies, first-layer Reject'
		),
		'eprivacy-5-3': source(
			'law',
			'https://eur-lex.europa.eu/eli/dir/2002/58/oj',
			`Directive 2002/58/EC Art 5(3) (${ON_FILE}: eu/eprivacy/art-5)`
		),
		'lssi-22': source(
			'law',
			'https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758',
			`Ley 34/2002 (LSSI) art 22(2) (${ON_FILE}: es/lssi/art-22, boe.es, version of 11 May 2014)`
		),
	},
};

/**
 * Switzerland: no consent for cookies as such. The Telecommunications Act
 * art 45c asks for information and a way to refuse, so device access is
 * objectable; the revised FADP asks for express consent only for high-risk
 * profiling (art 6(7)), which none of the sandbox tools declare.
 */
export const chFadp: Pack = {
	activities: {
		'device-access': {
			default: 'can-object',
			display: display(
				'Storage and access: inform and allow refusal',
				'Processing data on the device is allowed when the person is told about it and can refuse it (TCA art 45c).'
			),
			exceptions: [
				{
					display: display(
						'Strictly necessary',
						'Needed to deliver the service the person uses.'
					),
					id: 'strictly-necessary',
					requirement: 'exempt',
					sources: ['tca-45c'],
					when: [{ fact: 'purpose', in: ['necessary'] }],
				},
			],
			id: 'storage-and-access',
			sources: ['tca-45c'],
		},
		// The interpretation matches only high-risk profiling, so this row
		// never touches ordinary analytics or ads.
		profiling: {
			default: 'consent',
			display: display(
				'High-risk profiling: express consent',
				'Profiling that carries a high risk needs express consent (FADP art 6(7)).'
			),
			id: 'high-risk-profiling',
			sources: ['fadp-6-7'],
		},
	},
	appliesTo: ['CH'],
	display: display(
		'Switzerland (TCA art 45c, revised FADP)',
		'Tell visitors about storage and access and let them refuse; consent only for high-risk profiling.'
	),
	effective: { from: FADP_FROM },
	id: 'ch-fadp',
	interpretations: [
		{ ...deviceAccess, sources: ['tca-45c'] },
		{
			activity: 'profiling',
			id: 'profiles',
			sources: ['fadp-6-7'],
			when: [{ fact: 'profiling', in: ['high-risk'] }],
		},
	],
	kind: 'authority',
	rights: [],
	schema: 2,
	settings: [],
	sources: {
		'fadp-6-7': source(
			'law',
			'https://www.fedlex.admin.ch/eli/cc/2022/491/en',
			`FADP art 5(g), 6(7) (${NOT_ON_FILE}: ch/fadp)`
		),
		'tca-45c': source(
			'law',
			'https://www.fedlex.admin.ch/eli/cc/1997/2187_2187_2187/en',
			`Telecommunications Act art 45c (${NOT_ON_FILE})`
		),
	},
};

const optOutRow = (id: string, title: string, summary: string) => ({
	default: 'opt-out' as const,
	display: display(title, summary),
	id,
});

/**
 * Oregon: OCPA opt-outs for sale, targeted ads and profiling, GPC as an
 * opt-out, and from 1 January 2026 (HB 2008) a ban on selling a known
 * under-16's data, targeting ads at them or profiling them: consent cannot
 * reopen it.
 */
const under16Ban = (activity: string) => ({
	ages: { below: 16 },
	display: display(
		'Under 16: not allowed',
		'A known under-16’s data may not be sold, used for targeted ads or profiled (HB 2008, 2025).'
	),
	effective: { from: OREGON_MINORS_FROM },
	id: `under-16-${activity}`,
	requirement: 'prohibited' as const,
	sources: ['hb-2008'],
});

export const usOr: Pack = {
	activities: {
		profiling: {
			...optOutRow(
				'profiling',
				'Profiling: opt-out',
				'Consumers may opt out of profiling that produces significant effects.'
			),
			raises: [under16Ban('profiling')],
			sources: ['ocpa'],
		},
		sale: {
			...optOutRow(
				'sale',
				'Sale: opt-out',
				'Consumers may opt out of the sale of their personal data.'
			),
			raises: [under16Ban('sale')],
			sources: ['ocpa'],
		},
		'sensitive-use': {
			default: 'consent',
			display: display(
				'Sensitive data: consent first',
				'Processing sensitive data, such as health data, needs the consumer’s consent.'
			),
			id: 'sensitive-use',
			sources: ['ocpa-sensitive'],
		},
		'targeted-ads': {
			...optOutRow(
				'targeted-ads',
				'Targeted ads: opt-out',
				'Consumers may opt out of targeted advertising.'
			),
			raises: [under16Ban('targeted-ads')],
			sources: ['ocpa'],
		},
	},
	appliesTo: ['US-OR'],
	display: display(
		'Oregon (OCPA, HB 2008)',
		'Opt out of sale, targeted ads and profiling; GPC honoured; consent before sensitive data; no sale or targeted ads for a known under-16.'
	),
	effective: { from: OCPA_FROM },
	id: 'us-or',
	interpretations: [
		{
			activity: 'sale',
			id: 'sells',
			sources: ['ocpa'],
			when: [{ fact: 'valueExchange', in: ['monetary', 'other'] }],
		},
		{
			activity: 'targeted-ads',
			id: 'targets',
			sources: ['ocpa'],
			when: [{ fact: 'adTargeting', in: ['cross-context'] }],
		},
		{
			activity: 'profiling',
			display: display(
				'Profiles with significant effects',
				'Profiling that feeds decisions with legal or similarly significant effects.'
			),
			id: 'profiles',
			sources: ['ocpa'],
			when: [{ fact: 'profiling', in: ['legal-or-similar-effect'] }],
		},
		{
			activity: 'sensitive-use',
			display: display(
				'Processes sensitive data',
				'The service handles health, biometric or other sensitive data.'
			),
			id: 'sensitive',
			sources: ['ocpa-sensitive'],
			when: [{ fact: 'dataCategories', intersects: SENSITIVE }],
		},
	],
	kind: 'authority',
	rights: [
		{
			activities: ['sale', 'targeted-ads', 'profiling'],
			display: display(
				'Opt out of sale, targeted ads and profiling',
				'A persistent link on every page.'
			),
			id: 'opt-out',
			key: 'opt-out-sale-targeted-ads-profiling',
			placement: ['persistent-link', 'settings'],
			scope: 'both',
			sources: ['ocpa'],
			titles: { en: 'Your Privacy Choices' },
		},
	],
	schema: 2,
	settings: [
		{
			display: display(
				'Refusing as easy as agreeing',
				'Consent obtained through a dark pattern is not consent, so Reject sits on the first layer next to Accept.'
			),
			id: 'equal-choice',
			sources: ['ocpa-consent'],
			value: { equalProminence: true, rejectOnFirstLayer: true },
		},
		{
			display: display(
				'Honour opt-out preference signals',
				'Treat GPC as an opt-out of sale and targeted advertising.'
			),
			id: 'opt-out-signals',
			sources: ['ocpa'],
			value: {
				gpc: [
					{ activity: 'sale', handling: 'required' },
					{ activity: 'targeted-ads', handling: 'required' },
				],
				signalStatus: true,
			},
		},
	],
	sources: {
		'hb-2008': source(
			'law',
			'https://olis.oregonlegislature.gov/liz/2025R1/Measures/Overview/HB2008',
			`HB 2008 (2025), ORS 646A.570–589 as amended (${NOT_ON_FILE}: us-or/ocpa)`
		),
		ocpa: source(
			'law',
			'https://oregonlegislature.gov/bills_laws/ors/ors646A.html',
			`Oregon Consumer Privacy Act, ORS 646A.570–589 (${NOT_ON_FILE}: us-or/ocpa)`
		),
		'ocpa-consent': source(
			'product',
			'https://oregonlegislature.gov/bills_laws/ors/ors646A.html',
			`Sandbox choice, inferred from ORS 646A.570: consent obtained through dark patterns is not consent (${NOT_ON_FILE}: us-or/ocpa)`
		),
		'ocpa-sensitive': source(
			'law',
			'https://oregonlegislature.gov/bills_laws/ors/ors646A.html',
			`ORS 646A.578(2)(b), sensitive data (${NOT_ON_FILE}: us-or/ocpa)`
		),
	},
};

/**
 * Connecticut: CTDPA opt-outs for sale and targeted ads, GPC as an
 * opt-out, and consent before processing sensitive data such as health
 * data (§42-520(a)(4)). The sensitive rule is the one that puts a choice
 * banner in front of a US visitor.
 */
export const usCt: Pack = {
	activities: {
		sale: {
			...optOutRow(
				'sale',
				'Sale: opt-out',
				'Consumers may opt out of the sale of their personal data.'
			),
			sources: ['ctdpa'],
		},
		'sensitive-use': {
			default: 'consent',
			display: display(
				'Sensitive data: consent first',
				'Processing sensitive data, such as health data, needs the consumer’s consent.'
			),
			id: 'sensitive-use',
			sources: ['ctdpa-520'],
		},
		'targeted-ads': {
			...optOutRow(
				'targeted-ads',
				'Targeted ads: opt-out',
				'Consumers may opt out of targeted advertising.'
			),
			sources: ['ctdpa'],
		},
	},
	appliesTo: ['US-CT'],
	display: display(
		'Connecticut (CTDPA)',
		'Opt out of sale and targeted ads, GPC honoured, and consent before sensitive data such as health data.'
	),
	effective: { from: CTDPA_FROM },
	id: 'us-ct',
	interpretations: [
		{
			activity: 'sale',
			id: 'sells',
			sources: ['ctdpa'],
			when: [{ fact: 'valueExchange', in: ['monetary', 'other'] }],
		},
		{
			activity: 'targeted-ads',
			id: 'targets',
			sources: ['ctdpa'],
			when: [{ fact: 'adTargeting', in: ['cross-context'] }],
		},
		{
			activity: 'sensitive-use',
			display: display(
				'Processes sensitive data',
				'The service handles health, biometric or other sensitive data.'
			),
			id: 'sensitive',
			sources: ['ctdpa-520'],
			when: [
				{
					fact: 'dataCategories',
					intersects: SENSITIVE,
				},
			],
		},
	],
	kind: 'authority',
	rights: [
		{
			activities: ['sale', 'targeted-ads'],
			display: display(
				'Opt out of sale and targeted ads',
				'A persistent link on every page.'
			),
			id: 'opt-out',
			key: 'opt-out-sale-targeted-ads',
			placement: ['persistent-link', 'settings'],
			scope: 'both',
			sources: ['ctdpa'],
			titles: { en: 'Your Privacy Choices' },
		},
	],
	schema: 2,
	settings: [
		{
			display: display(
				'Refusing as easy as agreeing',
				'Consent obtained through a dark pattern is not consent, so Reject sits on the first layer next to Accept.'
			),
			id: 'equal-choice',
			sources: ['ctdpa-consent'],
			value: { equalProminence: true, rejectOnFirstLayer: true },
		},
		{
			display: display(
				'Honour opt-out preference signals',
				'Treat GPC as an opt-out of sale and targeted advertising.'
			),
			id: 'opt-out-signals',
			sources: ['ctdpa'],
			value: {
				gpc: [
					{ activity: 'sale', handling: 'required' },
					{ activity: 'targeted-ads', handling: 'required' },
				],
				signalStatus: true,
			},
		},
	],
	sources: {
		ctdpa: source(
			'law',
			'https://www.cga.ct.gov/current/pub/chap_743jj.htm',
			`Connecticut Data Privacy Act, Gen. Stat. §42-515 ff. (${NOT_ON_FILE}: us-ct/ctdpa)`
		),
		'ctdpa-520': source(
			'law',
			'https://www.cga.ct.gov/current/pub/chap_743jj.htm',
			`Gen. Stat. §42-520(a)(4), sensitive data (${NOT_ON_FILE}: us-ct/ctdpa)`
		),
		'ctdpa-consent': source(
			'product',
			'https://www.cga.ct.gov/current/pub/chap_743jj.htm',
			`Sandbox choice, inferred from Gen. Stat. §42-515: consent obtained through dark patterns is not consent (${NOT_ON_FILE}: us-ct/ctdpa)`
		),
	},
};

/**
 * Germany: TDDDG §25 (implementing ePrivacy Art 5(3)) and GDPR. Consent is
 * required before any non-strictly-necessary storage or access; DSK guidance
 * requires Reject all on the first layer at equal prominence with Accept all.
 */
export const deTdddg: Pack = {
	activities: {
		'device-access': {
			default: 'consent',
			display: display(
				'Storage and access needs consent',
				'Storing or reading information on the device needs consent unless strictly necessary (TDDDG §25).'
			),
			exceptions: [
				{
					display: display(
						'Strictly necessary',
						'Strictly necessary to provide a digital service expressly requested by the user (TDDDG §25(2) no. 2).'
					),
					id: 'strictly-necessary',
					requirement: 'exempt',
					sources: ['tdddg-25'],
					when: [{ fact: 'purpose', in: ['necessary'] }],
				},
			],
			id: 'storage-and-access',
			sources: ['tdddg-25', 'eprivacy-5-3'],
		},
	},
	appliesTo: ['DE'],
	display: display(
		'Germany (TDDDG §25, GDPR)',
		'Consent before non-essential storage or access; Reject all on the first layer at equal weight with Accept all.'
	),
	effective: { from: TDDDG_FROM },
	id: 'de-tdddg',
	interpretations: [{ ...deviceAccess, sources: ['tdddg-25'] }],
	kind: 'authority',
	rights: [],
	schema: 2,
	settings: [
		{
			display: display(
				'Reject as easy as accept',
				'Reject all on the first layer with the same prominence as Accept all (DSK guidance).'
			),
			id: 'equal-choice',
			sources: ['dsk-telemedien'],
			value: { equalProminence: true, rejectOnFirstLayer: true },
		},
	],
	sources: {
		'dsk-telemedien': source(
			'guidance',
			'https://www.datenschutzkonferenz-online.de/',
			'DSK, Orientierungshilfe Telemedien (equal first-layer Reject)'
		),
		'eprivacy-5-3': source(
			'law',
			'https://eur-lex.europa.eu/eli/dir/2002/58/oj',
			`Directive 2002/58/EC Art 5(3) (${ON_FILE}: eu/eprivacy/art-5)`
		),
		'tdddg-25': source(
			'law',
			'https://www.gesetze-im-internet.de/ttdsg/__25.html',
			`TDDDG §25 (${NOT_ON_FILE}: de/tdddg/25)`
		),
	},
};

/**
 * Japan: Act on the Protection of Personal Information (APPI). Ordinary
 * cookies and analytics run without a prior consent banner; no first-layer
 * prompt is required in this illustrative sandbox model.
 */
export const jpAppi: Pack = {
	activities: {
		'device-access': {
			default: 'exempt',
			display: display(
				'No prior cookie banner required',
				'Ordinary device storage and analytics run without a first-layer consent banner under this illustrative APPI model.'
			),
			id: 'storage-and-access',
			sources: ['appi'],
		},
	},
	appliesTo: ['JP'],
	display: display(
		'Japan (APPI)',
		'No prior consent banner for standard cookies and analytics in this illustrative model.'
	),
	effective: { from: APPI_FROM },
	id: 'jp-appi',
	interpretations: [{ ...deviceAccess, sources: ['appi'] }],
	kind: 'authority',
	rights: [],
	schema: 2,
	settings: [],
	sources: {
		appi: source(
			'law',
			'https://www.ppc.go.jp/en/legal/',
			`APPI (${NOT_ON_FILE}: jp/appi)`
		),
	},
};

export const WORLD_PACKS: readonly Pack[] = [
	deTdddg,
	esLssi,
	chFadp,
	jpAppi,
	usOr,
	usCt,
];
