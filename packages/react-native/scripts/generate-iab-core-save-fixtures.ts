import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	GVL,
	PurposeRestriction,
	TCModel,
	TCString,
} from '@iabtechlabtcf/core';

interface PublisherRestrictionInput {
	purposeId: number;
	type: number;
	vendorIds: number[];
}

interface IabConfigurationInput {
	cmpId: number;
	cmpVersion: number;
	consentLanguage: string;
	consentScreen: number;
	numCustomPurposes: number;
	publisherCountryCode: string;
	publisherRestrictions: PublisherRestrictionInput[];
}

interface IabChoicesInput {
	publisherConsents: number[];
	publisherCustomConsents: number[];
	publisherCustomLegitimateInterests: number[];
	publisherLegitimateInterests: number[];
	purposeConsents: number[];
	purposeLegitimateInterests: number[];
	purposeObjections: number[];
	specialFeatureOptIns: number[];
	vendorConsents: number[];
	vendorLegitimateInterests: number[];
	vendorObjections: number[];
}

type CoreSaveStep =
	| { kind: 'advanceClock'; ms: number }
	| { kind: 'save'; intent: 'all' }
	| { kind: 'save'; intent: 'necessary' }
	| {
			categories: Record<string, boolean>;
			choices: IabChoicesInput;
			intent: 'iab';
			kind: 'save';
	  };

interface CoreSaveCaseDefinition {
	configuration: IabConfigurationInput;
	expectedChoices: IabChoicesInput | null;
	expectedErrorCode: string | null;
	expectedOk: boolean;
	iabListMaxAgeMs: number;
	id: string;
	steps: CoreSaveStep[];
}

const definition = (id: number) => ({
	description: `Purpose ${id}`,
	id,
	name: `Purpose ${id}`,
});

const vendor = (id: number, purposes: number[], legIntPurposes: number[]) => ({
	cookieMaxAgeSeconds: 0,
	features: [],
	flexiblePurposes: [2],
	id,
	legIntPurposes,
	name: `Vendor ${id}`,
	policyUrl: 'https://vendor.example/privacy',
	purposes,
	specialFeatures: [],
	specialPurposes: [],
	usesCookies: false,
	usesNonCookieAccess: false,
});

const gvlData = {
	features: {},
	gvlSpecificationVersion: 2,
	lastUpdated: '2025-09-17T00:00:00Z',
	purposes: { 1: definition(1), 2: definition(2), 7: definition(7) },
	specialFeatures: { 1: definition(1) },
	specialPurposes: {},
	stacks: {},
	tcfPolicyVersion: 5,
	vendorListVersion: 42,
	vendors: { 1: vendor(1, [1, 2], [2]), 2: vendor(2, [], [2, 7]) },
};

const emptyChoices: IabChoicesInput = {
	publisherConsents: [],
	publisherCustomConsents: [],
	publisherCustomLegitimateInterests: [],
	publisherLegitimateInterests: [],
	purposeConsents: [],
	purposeLegitimateInterests: [],
	purposeObjections: [],
	specialFeatureOptIns: [],
	vendorConsents: [],
	vendorLegitimateInterests: [],
	vendorObjections: [],
};

const acceptAllChoices: IabChoicesInput = {
	...emptyChoices,
	purposeConsents: [1, 2],
	purposeLegitimateInterests: [2, 7],
	vendorConsents: [1],
	vendorLegitimateInterests: [1, 2],
};

const customChoices: IabChoicesInput = {
	...emptyChoices,
	publisherCustomConsents: [2],
	purposeConsents: [1],
	purposeLegitimateInterests: [7],
	purposeObjections: [2],
	specialFeatureOptIns: [1],
	vendorConsents: [1],
	vendorObjections: [2],
};

const restrictionChoices: IabChoicesInput = {
	...emptyChoices,
	publisherConsents: [2],
	purposeConsents: [2],
	vendorConsents: [2],
};

const baseConfiguration: IabConfigurationInput = {
	cmpId: 53,
	cmpVersion: 7,
	consentLanguage: 'EN',
	consentScreen: 1,
	numCustomPurposes: 2,
	publisherCountryCode: 'GB',
	publisherRestrictions: [],
};

const NOW = 1_758_100_000_000;
const DEFAULT_MAX_AGE_MS = 604_800_000;

const CASE_DEFINITIONS: CoreSaveCaseDefinition[] = [
	{
		configuration: baseConfiguration,
		expectedChoices: acceptAllChoices,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: DEFAULT_MAX_AGE_MS,
		id: 'accept-all',
		steps: [{ intent: 'all', kind: 'save' }],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: emptyChoices,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: DEFAULT_MAX_AGE_MS,
		id: 'necessary-only',
		steps: [{ intent: 'necessary', kind: 'save' }],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: emptyChoices,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: DEFAULT_MAX_AGE_MS,
		id: 'necessary-only-after-accept-all',
		steps: [
			{ intent: 'all', kind: 'save' },
			{ kind: 'advanceClock', ms: 1000 },
			{ intent: 'necessary', kind: 'save' },
		],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: customChoices,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: DEFAULT_MAX_AGE_MS,
		id: 'custom-iab-save',
		steps: [
			{
				categories: { marketing: true },
				choices: customChoices,
				intent: 'iab',
				kind: 'save',
			},
		],
	},
	{
		configuration: {
			...baseConfiguration,
			publisherRestrictions: [{ purposeId: 2, type: 1, vendorIds: [2] }],
		},
		expectedChoices: restrictionChoices,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: DEFAULT_MAX_AGE_MS,
		id: 'custom-iab-save-with-restriction',
		steps: [
			{
				categories: { marketing: true },
				choices: restrictionChoices,
				intent: 'iab',
				kind: 'save',
			},
		],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: null,
		expectedErrorCode: 'iab-list-stale',
		expectedOk: false,
		iabListMaxAgeMs: 1000,
		id: 'stale-vendor-list-refuses-accept-all',
		steps: [
			{ kind: 'advanceClock', ms: 1000 },
			{ intent: 'all', kind: 'save' },
		],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: null,
		expectedErrorCode: 'iab-list-stale',
		expectedOk: false,
		iabListMaxAgeMs: 1000,
		id: 'stale-vendor-list-refuses-custom-iab-save',
		steps: [
			{ kind: 'advanceClock', ms: 1000 },
			{
				categories: { marketing: true },
				choices: customChoices,
				intent: 'iab',
				kind: 'save',
			},
		],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: null,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: 1000,
		id: 'stale-vendor-list-necessary-only',
		steps: [
			{ kind: 'advanceClock', ms: 1000 },
			{ intent: 'necessary', kind: 'save' },
		],
	},
	{
		configuration: baseConfiguration,
		expectedChoices: null,
		expectedErrorCode: null,
		expectedOk: true,
		iabListMaxAgeMs: 1000,
		id: 'stale-vendor-list-necessary-only-after-accept-all',
		steps: [
			{ intent: 'all', kind: 'save' },
			{ kind: 'advanceClock', ms: 1000 },
			{ intent: 'necessary', kind: 'save' },
		],
	},
];

const encodeTcString = (
	gvl: GVL,
	configuration: IabConfigurationInput,
	choices: IabChoicesInput
): string => {
	const model = new TCModel(gvl);
	model.cmpId = configuration.cmpId;
	model.cmpVersion = configuration.cmpVersion;
	model.consentScreen = configuration.consentScreen;
	model.publisherCountryCode = configuration.publisherCountryCode;
	model.isServiceSpecific = true;
	model.created = new Date(Math.floor(NOW / 86_400_000) * 86_400_000);
	model.lastUpdated = model.created;
	for (const id of choices.purposeConsents) {
		model.purposeConsents.set(id);
	}
	for (const id of choices.purposeLegitimateInterests) {
		model.purposeLegitimateInterests.set(id);
	}
	for (const id of choices.vendorConsents) {
		model.vendorConsents.set(id);
	}
	for (const id of choices.vendorLegitimateInterests) {
		model.vendorLegitimateInterests.set(id);
	}
	for (const id of choices.specialFeatureOptIns) {
		model.specialFeatureOptins.set(id);
	}
	for (const id of [1, 2]) {
		model.vendorsDisclosed.set(id);
	}
	for (const id of choices.publisherConsents) {
		model.publisherConsents.set(id);
	}
	for (const id of choices.publisherLegitimateInterests) {
		model.publisherLegitimateInterests.set(id);
	}
	model.numCustomPurposes = configuration.numCustomPurposes;
	for (const id of choices.publisherCustomConsents) {
		model.publisherCustomConsents.set(id);
	}
	for (const id of choices.publisherCustomLegitimateInterests) {
		model.publisherCustomLegitimateInterests.set(id);
	}
	for (const restriction of configuration.publisherRestrictions) {
		for (const id of restriction.vendorIds) {
			model.publisherRestrictions.add(
				id,
				new PurposeRestriction(restriction.purposeId, restriction.type)
			);
		}
	}
	return TCString.encode(model);
};

const BASE64URL_ALPHABET =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const storageBusFromTcString = (
	tcString: string
): Record<string, number | string> => {
	const decoded = TCString.decode(tcString);
	const bits = (
		vector: { has: (id: number) => boolean; maxId: number },
		width = vector.maxId
	) =>
		Array.from({ length: width }, (_, index) =>
			vector.has(index + 1) ? '1' : '0'
		).join('');
	const values: Record<string, number | string> = {
		IABTCF_CmpSdkID: decoded.cmpId,
		IABTCF_CmpSdkVersion: decoded.cmpVersion,
		IABTCF_DisclosedVendors: bits(decoded.vendorsDisclosed),
		IABTCF_PolicyVersion: decoded.policyVersion,
		IABTCF_PublisherCC: decoded.publisherCountryCode,
		IABTCF_PurposeConsents: bits(decoded.purposeConsents, 24),
		IABTCF_PurposeLegitimateInterests: bits(
			decoded.purposeLegitimateInterests,
			24
		),
		IABTCF_PurposeOneTreatment: Number(decoded.purposeOneTreatment),
		IABTCF_SpecialFeaturesOptIns: bits(decoded.specialFeatureOptins, 12),
		IABTCF_TCString: tcString,
		IABTCF_UseNonStandardTexts: Number(decoded.useNonStandardTexts),
		IABTCF_VendorConsents: bits(decoded.vendorConsents),
		IABTCF_VendorLegitimateInterests: bits(decoded.vendorLegitimateInterests),
		IABTCF_gdprApplies: 1,
	};
	const hasPublisher = tcString
		.split('.')
		.some(
			(segment, index) =>
				index > 0 &&
				Math.floor(BASE64URL_ALPHABET.indexOf(segment[0] ?? '') / 8) === 3
		);
	if (hasPublisher) {
		values.IABTCF_PublisherConsent = bits(decoded.publisherConsents, 24);
		values.IABTCF_PublisherCustomPurposesConsents = bits(
			decoded.publisherCustomConsents,
			decoded.numCustomPurposes
		);
		values.IABTCF_PublisherCustomPurposesLegitimateInterests = bits(
			decoded.publisherCustomLegitimateInterests,
			decoded.numCustomPurposes
		);
		values.IABTCF_PublisherLegitimateInterests = bits(
			decoded.publisherLegitimateInterests,
			24
		);
	}
	const restrictions = decoded.publisherRestrictions;
	const width = restrictions.getMaxVendorId();
	for (const restriction of restrictions.getRestrictions()) {
		const key = `IABTCF_PublisherRestrictions${restriction.purposeId}`;
		const row = (
			typeof values[key] === 'string' ? values[key] : '_'.repeat(width)
		).split('');
		for (let id = 1; id <= width; id += 1) {
			if (
				restrictions.getRestrictionType(id, restriction.purposeId) ===
				restriction.restrictionType
			) {
				row[id - 1] = String(restriction.restrictionType);
			}
		}
		values[key] = row.join('');
	}
	return Object.fromEntries(
		Object.entries(values).toSorted(([a], [b]) => a.localeCompare(b))
	);
};

const baseStorageBus = (
	configuration: IabConfigurationInput
): Record<string, number | string> => ({
	IABTCF_CmpSdkID: configuration.cmpId,
	IABTCF_CmpSdkVersion: configuration.cmpVersion,
	IABTCF_PolicyVersion: gvlData.tcfPolicyVersion,
	IABTCF_gdprApplies: 1,
});

/**
 * Generates shared IAB TCF ConsentCore save cases for both Swift and Android.
 * Expected TC strings and IABTCF_* storage rows come from `@iabtechlabtcf/core`.
 */
export const iabCoreSaveFixtures = async function iabCoreSaveFixtures() {
	const gvl = new GVL(gvlData);
	await gvl.readyPromise;
	return {
		cases: CASE_DEFINITIONS.map((entry) => {
			const tcString =
				entry.expectedChoices === null
					? null
					: encodeTcString(gvl, entry.configuration, entry.expectedChoices);
			const storageBus =
				tcString === null
					? baseStorageBus(entry.configuration)
					: storageBusFromTcString(tcString);
			return {
				configuration: entry.configuration,
				expected: {
					errorCode: entry.expectedErrorCode,
					iabConsent:
						tcString === null
							? null
							: {
									choices: entry.expectedChoices,
									tcString,
								},
					ok: entry.expectedOk,
					storageBus,
				},
				iabListMaxAgeMs: entry.iabListMaxAgeMs,
				id: entry.id,
				steps: entry.steps,
			};
		}),
		description:
			'Shared IAB TCF ConsentCore save cases replayed by both Swift and Android. Each case boots a core over gvl and configuration, runs steps in order, and checks the final save outcome, published IAB consent, and IABTCF_* storage bus keys.',
		gvl: gvlData,
		now: NOW,
		oracle: { package: '@iabtechlabtcf/core', version: '1.5.22' },
	};
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const outDir = resolve(
		import.meta.dirname,
		'../../..',
		'packages/native-protocol/iab'
	);
	mkdirSync(outDir, { recursive: true });
	const output = process.argv[2] ?? resolve(outDir, 'core-save-cases.json');
	writeFileSync(
		output,
		`${JSON.stringify(await iabCoreSaveFixtures(), null, '\t')}\n`
	);
}
