/**
 * The sandbox's policy packs, coverage table and release. ILLUSTRATIVE:
 * counsel has not reviewed any of this content. Rows follow the research
 * folder (`~/inth-context/policy-packs-v2/`: `final-shape.md`,
 * `impl/defaults.md`, `research/industry.md`, `jurisdictions/`), and every
 * row names the provision it stands for, but which services meet which
 * exception, and every value here, is a counsel question (spec §9).
 *
 * The engine (`@inth/policy-packs`) compiles these packs with the
 * project's services and resolves them per place; nothing below is a
 * hand-written outcome.
 */
import type {
	PurposeDefaults,
	TerritoryTable,
} from '@inth/policy-packs/artifact';
import type {
	CoverageEntry,
	Pack,
	PackSource,
	Purpose,
	Release,
	Territory,
} from '@inth/policy-packs/types';

import { chFadp, deTdddg, esLssi, jpAppi, WORLD_PACKS } from './packs-world';

const OPTIONAL: readonly Purpose[] = [
	'functionality',
	'experience',
	'measurement',
	'marketing',
];

const law = (uri: string, locator: string): PackSource => ({
	force: 'law',
	locator,
	uri,
});

const display = (title: string, summary: string): Pack['display'] => ({
	en: { summary, title },
});

/** UK Schedule A1 came into force on 5 February 2026 (SI 2026/82). */
const UK_SCH_A1_FROM = '2026-02-05T00:00:00Z';
const CPRA_FROM = '2023-01-01T00:00:00Z';
const COPPA_FROM = '2025-06-23T00:00:00Z';
/** Vermont's start date as the research gives it (council round 1, preset review notes); unverified. */
export const VERMONT_FROM = '2028-01-01T00:00:00Z';

/**
 * UK: PECR reg. 6 with the Schedule A1 exceptions inserted by the Data
 * (Use and Access) Act 2025 s.142 and Sch. 12. Sources: factory answer
 * `jurisdictions/factory/a-uk-ch-tr.md` (reg. 6 text) and
 * `research/industry.md` (Sch A1 paras 4–6, ICO guidance of 29 Apr 2026).
 *
 * `withNoticeFloor`: the pack keeps `firstLayerFloor: 'notice'` until
 * counsel confirms a persistent settings link gives "clear and
 * comprehensive information" (spec §9, `impl/defaults.md` §2). Without it
 * the revision 11 least-UI rule puts an exempt-with-objection service's
 * notice on the settings link (acceptance case 28).
 */
export const gbPecr = function gbPecr(withNoticeFloor: boolean): Pack {
	return {
		activities: {
			'device-access': {
				default: 'consent',
				display: display(
					'Storage and access needs consent',
					'Storing or reading information on the device needs consent unless a Schedule A1 exception applies.'
				),
				exceptions: [
					{
						display: display(
							'Strictly necessary',
							'Strictly necessary to provide the service the person asked for (Sch A1 para 4).'
						),
						id: 'strictly-necessary',
						requirement: 'exempt',
						sources: ['sch-a1-4'],
						when: [{ fact: 'purpose', in: ['necessary'] }],
					},
					{
						display: display(
							'Statistics',
							'Sole purpose is statistics to improve the site, shared only with those helping improve it, nothing the device emits on its own; clear information and a free way to object (Sch A1 para 5).'
						),
						id: 'statistics',
						requirement: 'objectable',
						sources: ['sch-a1-5', 'ico-exceptions'],
						when: [
							{ fact: 'soleServiceImprovement', is: true },
							{
								fact: 'onwardTransfer',
								in: ['none', 'improvement-providers'],
							},
							{ fact: 'collectsEmittedInfo', is: false },
						],
					},
					{
						display: display(
							'Appearance or functionality',
							'Sole purpose is adapting the appearance or function of the site to the person; same notice and objection conditions (Sch A1 para 6).'
						),
						id: 'appearance',
						requirement: 'objectable',
						sources: ['sch-a1-6'],
						when: [{ fact: 'appearanceOnly', is: true }],
					},
				],
				id: 'storage-and-access',
				sources: ['pecr-6'],
			},
		},
		appliesTo: ['GB'],
		display: display(
			'UK PECR (storage and access)',
			'PECR reg. 6 as amended by the Data (Use and Access) Act 2025, with the Schedule A1 exceptions.'
		),
		duties: [
			{
				display: display(
					'Reject as easy as accept',
					'Reject all on the first layer with the same weight as Accept all.'
				),
				id: 'equal-choice',
				sources: ['ico-consent'],
				value: { equalProminence: true, rejectOnFirstLayer: true },
			},
			...(withNoticeFloor
				? [
						{
							display: display(
								'Notice on the first layer',
								'Until counsel confirms a settings link is enough for para 5, exempt services are announced on a first-layer notice with their objection switch (impl/defaults.md §2).'
							),
							id: 'notice-floor',
							sources: ['counsel-uk-c1'],
							value: {
								firstLayerFloor: 'notice' as const,
								objectionPlacement: 'first-layer' as const,
							},
						},
					]
				: []),
		],
		effective: { from: UK_SCH_A1_FROM },
		id: 'gb-pecr',
		interpretations: [
			{
				activity: 'device-access',
				display: display(
					'Stores or reads on the device',
					'Client-side code that stores or reads information on the device.'
				),
				id: 'stores-or-reads',
				sources: ['pecr-6'],
				when: [{ fact: 'accessesDevice', is: true }],
			},
			{
				activity: 'device-access',
				display: display(
					'Collects emitted information',
					'Reg. 6 now covers collecting information the device emits automatically (IP address, user agent).'
				),
				id: 'collects-emitted',
				sources: ['pecr-6'],
				when: [{ fact: 'collectsEmittedInfo', is: true }],
			},
		],
		kind: 'authority',
		rights: [],
		schema: 2,
		sources: {
			'counsel-uk-c1': {
				force: 'counsel',
				locator: 'spec §9 UK question (pending; cautious value kept)',
				uri: 'https://example.test/counsel/uk-c1',
			},
			'ico-consent': {
				force: 'guidance',
				locator: 'Storage and access technologies: how do we obtain consent?',
				uri: 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/',
			},
			'ico-exceptions': {
				force: 'guidance',
				locator: 'What are the exceptions? (29 Apr 2026)',
				uri: 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/',
			},
			'pecr-6': law(
				'https://www.legislation.gov.uk/uksi/2003/2426/regulation/6',
				'PECR reg. 6'
			),
			'sch-a1-4': law(
				'https://www.legislation.gov.uk/uksi/2003/2426/schedule/A1',
				'PECR Sch A1 para 4'
			),
			'sch-a1-5': law(
				'https://www.legislation.gov.uk/uksi/2003/2426/schedule/A1',
				'PECR Sch A1 para 5'
			),
			'sch-a1-6': law(
				'https://www.legislation.gov.uk/uksi/2003/2426/schedule/A1',
				'PECR Sch A1 para 6'
			),
		},
	};
};

/**
 * California: CCPA as amended by the CPRA, and the CPPA regulations.
 * Sources: `compliance-factory/2026-11-24-a3.md` (§§1798.120, 1798.121,
 * 1798.135 on file), `council/round-1-gemini-4-neon.md` (11 CCR §§7015,
 * 7025(c)(6), 7026(k), 7101), `impl/defaults.md` §2 (no banner; Notice at
 * Collection link; "Your Privacy Choices"; GPC honoured with status).
 * Not modelled: the right to limit sensitive personal information
 * (§1798.121) and ADMT (2027); `valueExchange` is left unknown in the
 * catalogue, so the sale row matches unknown (acceptance case 11).
 */
export const usCa: Pack = {
	activities: {
		sale: {
			default: 'opt-out',
			display: display(
				'Sale: opt-out',
				'Consumers may opt out of the sale of their personal information.'
			),
			id: 'sale',
			raises: [
				{
					ages: { atLeast: 13, below: 16 },
					display: display(
						'Minor 13 to 15: opt-in',
						'Selling or sharing a 13 to 15 year old consumer’s data needs their opt-in.'
					),
					id: 'minor-opt-in',
					requirement: 'consent',
					sources: ['ccpa-120-c'],
				},
				{
					ages: { below: 13 },
					display: display(
						'Child under 13: parent',
						'Selling or sharing a child’s data needs a parent’s authorisation.'
					),
					grantBy: 'guardian',
					id: 'child-parent',
					requirement: 'consent',
					sources: ['ccpa-120-c'],
				},
			],
			sources: ['ccpa-120'],
		},
		share: {
			default: 'opt-out',
			display: display(
				'Sharing for cross-context ads: opt-out',
				'Consumers may opt out of sharing for cross-context behavioural advertising.'
			),
			id: 'share',
			raises: [
				{
					ages: { atLeast: 13, below: 16 },
					id: 'minor-opt-in-share',
					requirement: 'consent',
					sources: ['ccpa-120-c'],
				},
				{
					ages: { below: 13 },
					grantBy: 'guardian',
					id: 'child-parent-share',
					requirement: 'consent',
					sources: ['ccpa-120-c'],
				},
			],
			sources: ['ccpa-120'],
		},
	},
	appliesTo: ['US-CA'],
	display: display(
		'California (CCPA / CPRA)',
		'Notice at collection, opt-out of sale and sharing, opt-out preference signals.'
	),
	duties: [
		{
			display: display(
				'Notice at Collection',
				'A notice at or before collection, also with no banner.'
			),
			id: 'notice-at-collection',
			sources: ['ccpa-100'],
			value: { noticeAtCollection: true },
		},
		{
			display: display(
				'Honour opt-out preference signals',
				'Treat GPC as a valid opt-out of sale and sharing and show whether it was processed.'
			),
			id: 'opt-out-signals',
			sources: ['ccpa-135', 'regs-7025'],
			value: {
				gpc: [
					{ activity: 'sale', handling: 'required' },
					{ activity: 'share', handling: 'required' },
				],
				signalStatus: true,
			},
		},
		{
			display: display(
				'Request records',
				'Keep records of opt-out requests for at least 24 months.'
			),
			id: 'request-records',
			sources: ['regs-7101'],
			value: { recordRetentionMin: 'P24M' },
		},
	],
	effective: { from: CPRA_FROM },
	id: 'us-ca',
	interpretations: [
		{
			activity: 'sale',
			display: display(
				'Sells',
				'Data goes to a third party for money or other valuable consideration (unknown counts).'
			),
			id: 'sells',
			sources: ['ccpa-140'],
			when: [{ fact: 'valueExchange', in: ['monetary', 'other'] }],
		},
		{
			activity: 'share',
			display: display(
				'Shares for cross-context ads',
				'Data is used for cross-context behavioural advertising.'
			),
			id: 'shares',
			sources: ['ccpa-140'],
			when: [{ fact: 'adTargeting', in: ['cross-context'] }],
		},
	],
	kind: 'authority',
	rights: [
		{
			activities: ['sale', 'share'],
			agentPermissionMayBeRequired: true,
			display: display(
				'Opt out of sale or sharing',
				'The “Your Privacy Choices” link with the CPPA icon.'
			),
			icon: 'ca-privacy-options',
			id: 'opt-out-sale-share',
			key: 'opt-out-sale-share',
			placement: ['persistent-link', 'settings'],
			scope: 'both',
			sources: ['ccpa-135', 'regs-7015'],
			titles: { en: 'Your Privacy Choices' },
			twoStepLift: true,
		},
	],
	schema: 2,
	sources: {
		'ccpa-100': law(
			'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.100',
			'Civ. Code §1798.100(a)'
		),
		'ccpa-120': law(
			'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.120',
			'Civ. Code §1798.120(a)'
		),
		'ccpa-120-c': law(
			'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.120',
			'Civ. Code §1798.120(c)'
		),
		'ccpa-135': law(
			'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.135',
			'Civ. Code §1798.135'
		),
		'ccpa-140': law(
			'https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.140',
			'Civ. Code §1798.140(ad), (ah)'
		),
		'regs-7015': law('https://cppa.ca.gov/regulations/', '11 CCR §7015(b)'),
		'regs-7025': law('https://cppa.ca.gov/regulations/', '11 CCR §7025(c)(6)'),
		'regs-7101': law('https://cppa.ca.gov/regulations/', '11 CCR §7101'),
	},
};

/**
 * US federal: COPPA, in every US coverage entry (spec D6). Only a known
 * child changes anything: with an unknown age every row stays `exempt`.
 * Source: `jurisdictions/factory/a-r7-verify.md` (16 CFR §312.5(a)(2),
 * eCFR 2026-08-17, in force 2025-06-23). Which disclosures are integral to
 * the service is counsel question "US federal" (spec §9).
 */
export const usCoppa: Pack = {
	activities: {
		processing: {
			default: 'exempt',
			id: 'collection',
			raises: [
				{
					ages: { below: 13 },
					display: display(
						'Parental consent to collect',
						'Collecting a child’s personal information needs verifiable parental consent.'
					),
					grantBy: 'guardian',
					id: 'parental-consent',
					requirement: 'consent',
					sources: ['coppa-312-5-a-1'],
				},
			],
			sources: ['coppa-312-5-a-1'],
		},
		share: {
			default: 'exempt',
			id: 'disclosure',
			raises: [
				{
					ages: { below: 13 },
					display: display(
						'Separate parental consent to disclose',
						'Disclosing a child’s data to third parties needs its own parental consent.'
					),
					grantBy: 'guardian',
					id: 'parental-consent-disclosure',
					requirement: 'consent',
					separate: true,
					sources: ['coppa-312-5-a-2'],
				},
			],
			sources: ['coppa-312-5-a-2'],
		},
	},
	appliesTo: ['US'],
	display: display(
		'US federal (COPPA)',
		'Children under 13: verifiable parental consent; separate consent to disclose to third parties.'
	),
	duties: [],
	effective: { from: COPPA_FROM },
	id: 'us-coppa',
	interpretations: [
		{
			activity: 'processing',
			id: 'collects',
			sources: ['coppa-312-5-a-1'],
			when: [{ fact: 'purpose', in: OPTIONAL }],
		},
		{
			activity: 'share',
			id: 'discloses',
			sources: ['coppa-312-5-a-2'],
			when: [{ fact: 'recipientWillAcquireAsPersonalData', is: true }],
		},
	],
	kind: 'authority',
	rights: [],
	schema: 2,
	sources: {
		'coppa-312-5-a-1': law(
			'https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.5',
			'16 CFR §312.5(a)(1)'
		),
		'coppa-312-5-a-2': law(
			'https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.5',
			'16 CFR §312.5(a)(2)'
		),
	},
};

/**
 * Vermont from 1 January 2028: a PLACEHOLDER. The research holds only the
 * start date (council round 1, `research/policy-pack-gaps-other-session.html`);
 * the compliance factory has no text (`compliance-factory/2026-11-24-a3.md`:
 * "Vermont each already asked 3×"). These rows copy the common US state
 * shape (opt-out of sale and targeted ads) only so the sandbox can show a
 * dated coverage change; they are not Vermont's law. GPC handling is
 * unknown, so the placeholder has none.
 */
export const usVtPlaceholder: Pack = {
	activities: {
		sale: { default: 'opt-out', id: 'sale', sources: ['placeholder'] },
		'targeted-ads': {
			default: 'opt-out',
			id: 'targeted-ads',
			sources: ['placeholder'],
		},
	},
	appliesTo: ['US-VT'],
	display: display(
		'Vermont (placeholder rows)',
		'Start date from the research only; rows copy the common state opt-out shape and are not Vermont’s text.'
	),
	duties: [],
	effective: { from: VERMONT_FROM },
	id: 'us-vt-placeholder',
	interpretations: [
		{
			activity: 'sale',
			id: 'sells',
			sources: ['placeholder'],
			when: [{ fact: 'valueExchange', in: ['monetary', 'other'] }],
		},
		{
			activity: 'targeted-ads',
			id: 'targets',
			sources: ['placeholder'],
			when: [{ fact: 'adTargeting', in: ['cross-context'] }],
		},
	],
	kind: 'authority',
	rights: [
		{
			activities: ['sale', 'targeted-ads'],
			id: 'opt-out',
			key: 'opt-out-sale-targeted-ads',
			placement: ['persistent-link', 'settings'],
			scope: 'both',
			sources: ['placeholder'],
			titles: { en: 'Opt out of sale and targeted advertising (placeholder)' },
		},
	],
	schema: 2,
	sources: {
		placeholder: {
			force: 'product',
			locator: 'Sandbox placeholder: no source text in the research',
			uri: 'https://example.test/placeholder/us-vt',
		},
	},
};

/** Inth's product fallback (spec D6): optional uses wait for a choice. */
const fallbackRows = (id: 'fallback' | 'unknown'): Pack => ({
	activities: {
		'device-access': {
			default: 'consent',
			id: 'device-access',
			sources: ['product'],
		},
		processing: { default: 'consent', id: 'processing', sources: ['product'] },
	},
	appliesTo: [],
	display: display(
		id === 'fallback' ? 'Fallback (no pack)' : 'Unknown location',
		'Inth product default: optional device access and processing wait for a choice.'
	),
	duties: [],
	effective: { from: '2026-01-01T00:00:00Z' },
	id,
	interpretations: [
		{
			activity: 'device-access',
			id: 'device',
			sources: ['product'],
			when: [{ fact: 'accessesDevice', is: true }],
		},
		{
			activity: 'processing',
			id: 'optional',
			sources: ['product'],
			when: [{ fact: 'purpose', in: OPTIONAL }],
		},
	],
	kind: id,
	rights: [],
	schema: 2,
	sources: {
		product: {
			force: 'product',
			locator: 'spec D6: withhold by default',
			uri: 'https://example.test/product/fallback',
		},
	},
});

export const TERRITORIES: TerritoryTable = {
	parents: {
		CH: [],
		DE: [],
		ES: [],
		GB: [],
		JP: [],
		US: [],
		'US-CA': ['US'],
		'US-CT': ['US'],
		'US-OR': ['US'],
		'US-VT': ['US'],
		'US-WY': ['US'],
	},
};

const COVERAGE: Readonly<Record<Territory, readonly CoverageEntry[]>> = {
	CH: [{ effective: { from: chFadp.effective.from }, packs: ['ch-fadp'] }],
	DE: [{ effective: { from: deTdddg.effective.from }, packs: ['de-tdddg'] }],
	ES: [{ effective: { from: esLssi.effective.from }, packs: ['es-lssi'] }],
	GB: [{ effective: { from: UK_SCH_A1_FROM }, packs: ['gb-pecr'] }],
	JP: [{ effective: { from: jpAppi.effective.from }, packs: ['jp-appi'] }],
	// A US place without a state: fallback plus the federal pack (D6).
	US: [{ effective: { from: COPPA_FROM }, packs: ['us-coppa'], partial: true }],
	'US-CA': [{ effective: { from: COPPA_FROM }, packs: ['us-ca', 'us-coppa'] }],
	'US-CT': [{ effective: { from: COPPA_FROM }, packs: ['us-ct', 'us-coppa'] }],
	'US-OR': [{ effective: { from: COPPA_FROM }, packs: ['us-or', 'us-coppa'] }],
	'US-VT': [
		{
			effective: { from: COPPA_FROM, until: VERMONT_FROM },
			packs: ['us-coppa'],
		},
		{
			effective: { from: VERMONT_FROM },
			packs: ['us-vt-placeholder', 'us-coppa'],
		},
	],
	// Covered, with no state law of its own: the federal pack only.
	'US-WY': [{ effective: { from: COPPA_FROM }, packs: ['us-coppa'] }],
};

/** The product's purpose defaults: nothing assumed, so unknown facts stay cautious. */
export const PURPOSE_DEFAULTS: PurposeDefaults = {
	experience: {},
	functionality: {},
	marketing: {},
	measurement: {},
	necessary: {},
};

export const AGE_BOUNDS: readonly number[] = [13, 16];

export interface PackOptions {
	/** UK: keep the cautious first-layer notice floor (default true). */
	ukNoticeFloor: boolean;
}

export const allPacks = (options: PackOptions): Pack[] => [
	gbPecr(options.ukNoticeFloor),
	usCa,
	usCoppa,
	usVtPlaceholder,
	...WORLD_PACKS,
	fallbackRows('fallback'),
	fallbackRows('unknown'),
];

export const release = (options: PackOptions): Release => {
	const packs = allPacks(options);
	return {
		ageBounds: AGE_BOUNDS,
		catalogue: 'catalogue:sandbox',
		coverage: COVERAGE,
		engine: 'sandbox',
		hash: options.ukNoticeFloor ? 'release:sandbox' : 'release:sandbox-uk-link',
		id: 'sandbox',
		packs: packs.map((p) => ({ hash: `pack:${p.id}`, id: p.id })),
		publishedAt: '2026-11-01T00:00:00Z',
		purposeDefaults: 'purpose-defaults:sandbox',
		signature: '',
		territories: 'territories:sandbox',
	};
};

/** Every pack by id, for showing a resolved constraint's pack and sources. */
export const packById = (options: PackOptions): Map<string, Pack> =>
	new Map(allPacks(options).map((p) => [p.id, p]));
