/**
 * The IAB preference centre's rows, built from the native snapshot.
 *
 * A port of `resolveIABDialogDisplayModel` and `processGVLForDialog` in
 * `@inth/sdk/iab/headless`, which this package may not import at runtime. The
 * one difference is where publisher restrictions come from: the web applies
 * them to the vendor list itself, and here the native core has already done
 * so in `iab.disclosure`, whose per-vendor bases are the ones the native gates
 * evaluate. A vendor the disclosure does not list is not active and is left
 * out, as the web's restricted list leaves it out.
 */

import type {
	GlobalVendorList,
	GVLVendor,
	NativeAdTechProvider,
	NativeIABCustomVendor,
	NativeIABDisclosure,
	NativeIABState,
} from '../../protocol';
import type {
	ConsentIabDisplayModel,
	ConsentIabDisplayRow,
	ConsentIabDisplayRowKind,
	ConsentIabDisplayToggle,
	ConsentIabProcessedPurpose,
	ConsentIabProcessedVendor,
} from '../iab-display.model';

/** Purpose 1 always leads on its own, as the web lists it. */
const STANDALONE_PURPOSE_ID = 1;

/** Purposes TCF never lets anyone claim under legitimate interest. */
const NEVER_LEGITIMATE_INTEREST = new Set([1, 3, 4, 5, 6]);

/** A row's processed purpose, with the ad tech providers it carries. */
type Purpose = ConsentIabProcessedPurpose & {
	readonly adTechProviders?: readonly NativeAdTechProvider[];
	readonly neededByAdTechProviders?: boolean;
};

/** The test id prefixes the web's `iabDisplayTestId` uses. */
const TEST_ID_PREFIX: Record<ConsentIabDisplayRowKind, string> = {
	feature: 'feature-item',
	purpose: 'purpose-item',
	'special-feature': 'special-feature-item',
	'special-purpose': 'special-purpose-item',
	stack: 'stack-item',
};

/** The test id the web gives a row: `iabDisplayTestId`. */
const testIdFor = (kind: ConsentIabDisplayRowKind, id: number): string =>
	`${TEST_ID_PREFIX[kind]}-${id}`;

/** An `http(s)` URL with a host, or `null`: the web's `resolveIABSafeUrl`. */
const safeUrl = function safeUrl(
	value: string | null | undefined
): string | null {
	if (typeof value !== 'string' || !/^https?:\/\//iu.test(value)) {
		return null;
	}
	try {
		const { hostname, protocol } = new URL(value);
		return (protocol === 'https:' || protocol === 'http:') && hostname
			? value
			: null;
	} catch {
		return null;
	}
};

/**
 * The vendor's privacy and legitimate-interest links, the web's
 * `resolveIABVendorUrls`: the exact language first, then its base language,
 * then English, then any other, each the first safe URL in that order.
 */
const vendorUrls = function vendorUrls(
	vendor: GVLVendor,
	language: string
): { policyUrl: string; legitimateInterestUrl: string | null } {
	const wanted = language.toLowerCase();
	const [base] = wanted.split('-');
	const rank = (langId: string): number => {
		const lang = langId.toLowerCase();
		if (lang === wanted) {
			return 0;
		}
		if (lang === base) {
			return 1;
		}
		return lang === 'en' ? 2 : 3;
	};
	const urls = [...(vendor.urls ?? [])].sort(
		(left, right) => rank(left.langId) - rank(right.langId)
	);
	const first = (pick: (url: (typeof urls)[number]) => string | undefined) => {
		for (const url of urls) {
			const safe = safeUrl(pick(url));
			if (safe !== null) {
				return safe;
			}
		}
		return null;
	};
	return {
		legitimateInterestUrl: first((url) => url.legIntClaim),
		policyUrl: first((url) => url.privacy) ?? '',
	};
};

/** The vendor list with each active vendor's bases as the native core restricts them. */
const restrictedVendors = function restrictedVendors(
	gvl: GlobalVendorList,
	disclosure: NativeIABDisclosure | null
): [string, GVLVendor][] {
	return Object.entries(gvl.vendors).flatMap(
		([id, vendor]): [string, GVLVendor][] => {
			if (disclosure === null) {
				return [[id, vendor]];
			}
			const bases = disclosure.vendors[id];
			return bases === undefined
				? []
				: [
						[
							id,
							{
								...vendor,
								legIntPurposes: [...bases.legitimateInterestPurposes],
								purposes: [...bases.consentPurposes],
							},
						],
					];
		}
	);
};

const mapGvlVendor = function mapGvlVendor(
	vendorId: string,
	vendor: GVLVendor,
	language: string,
	purposeId?: number
): ConsentIabProcessedVendor {
	const { legitimateInterestUrl, policyUrl } = vendorUrls(vendor, language);
	return {
		cookieMaxAgeSeconds: vendor.cookieMaxAgeSeconds ?? null,
		cookieRefresh: vendor.cookieRefresh,
		dataDeclaration: vendor.dataCategories ?? [],
		dataRetention:
			vendor.dataRetention as ConsentIabProcessedVendor['dataRetention'],
		deviceStorageDisclosureUrl: safeUrl(vendor.deviceStorageDisclosureUrl),
		features: vendor.features ?? [],
		id: Number(vendorId),
		isCustom: false,
		legIntPurposes: vendor.legIntPurposes ?? [],
		legitimateInterestUrl,
		name: vendor.name,
		policyUrl,
		purposes: vendor.purposes ?? [],
		specialFeatures: vendor.specialFeatures ?? [],
		specialPurposes: vendor.specialPurposes ?? [],
		usesCookies: vendor.usesCookies,
		usesLegitimateInterest:
			purposeId === undefined
				? false
				: (vendor.legIntPurposes?.includes(purposeId) ?? false),
		usesNonCookieAccess: vendor.usesNonCookieAccess,
	};
};

const mapCustomVendor = function mapCustomVendor(
	vendor: NativeIABCustomVendor,
	purposeId?: number
): ConsentIabProcessedVendor {
	const legIntPurposes = vendor.legIntPurposes.filter(
		(id) => !NEVER_LEGITIMATE_INTEREST.has(id)
	);
	return {
		cookieMaxAgeSeconds: vendor.cookieMaxAgeSeconds ?? null,
		dataDeclaration: [...vendor.dataCategories],
		deviceStorageDisclosureUrl: null,
		features: [...vendor.features],
		id: vendor.id,
		isCustom: true,
		legIntPurposes,
		legitimateInterestUrl: null,
		name: vendor.name,
		policyUrl: safeUrl(vendor.privacyPolicyUrl) ?? '',
		purposes: [...vendor.purposes],
		specialFeatures: [...vendor.specialFeatures],
		specialPurposes: [],
		usesCookies: vendor.usesCookies,
		usesLegitimateInterest:
			purposeId === undefined ? false : legIntPurposes.includes(purposeId),
		usesNonCookieAccess: vendor.usesNonCookieAccess,
	};
};

/** Each declared GVL entry with the vendors that declare it, dropping the ones nobody declares. */
const describe = function describe<
	Entry extends {
		description: string;
		descriptionLegal?: string;
		illustrations?: string[];
		name: string;
	},
>(
	entries: Record<string, Entry> | undefined,
	vendors: readonly [string, GVLVendor][],
	declares: (vendor: GVLVendor, id: number) => boolean,
	language: string
): ConsentIabProcessedPurpose[] {
	return Object.entries(entries ?? {})
		.map(([key, entry]) => {
			const id = Number(key);
			return {
				description: entry.description,
				descriptionLegal: entry.descriptionLegal,
				id,
				illustrations: entry.illustrations ?? [],
				name: entry.name,
				vendors: vendors
					.filter(([, vendor]) => declares(vendor, id))
					.map(([vendorId, vendor]) =>
						mapGvlVendor(vendorId, vendor, language)
					),
			};
		})
		.filter((entry) => entry.vendors.length > 0);
};

/** Purposes some vendor declares, plus the ones listed ad tech providers need. */
const processPurposes = function processPurposes(
	gvl: GlobalVendorList,
	vendors: readonly [string, GVLVendor][],
	customVendors: readonly NativeIABCustomVendor[],
	language: string,
	providers: readonly NativeAdTechProvider[],
	providerPurposeIds: readonly number[]
): Purpose[] {
	const needed = new Set(providers.length > 0 ? providerPurposeIds : []);
	return Object.entries(gvl.purposes)
		.map(([key, purpose]): Purpose => {
			const id = Number(key);
			const iabVendors = vendors
				.filter(
					([, vendor]) =>
						vendor.purposes.includes(id) || vendor.legIntPurposes.includes(id)
				)
				.map(([vendorId, vendor]) =>
					mapGvlVendor(vendorId, vendor, language, id)
				);
			const custom = customVendors
				.map((vendor) => mapCustomVendor(vendor, id))
				.filter(
					(vendor) =>
						vendor.purposes.includes(id) || vendor.legIntPurposes.includes(id)
				);
			return {
				description: purpose.description,
				descriptionLegal: purpose.descriptionLegal,
				id,
				illustrations: purpose.illustrations ?? [],
				name: purpose.name,
				vendors: [...iabVendors, ...custom],
				...(needed.has(id) && {
					adTechProviders: providers,
					neededByAdTechProviders: true,
				}),
			};
		})
		.filter(
			(purpose) => purpose.vendors.length > 0 || purpose.neededByAdTechProviders
		);
};

/** The web's stack grouping: the stacks covering the most purposes, two or more each. */
const groupIntoStacks = function groupIntoStacks(
	gvl: GlobalVendorList,
	purposes: readonly Purpose[]
): { stacks: ConsentIabDisplayModel['data']['stacks']; standalone: Purpose[] } {
	const lead = purposes.find((purpose) => purpose.id === STANDALONE_PURPOSE_ID);
	const others = purposes.filter(
		(purpose) => purpose.id !== STANDALONE_PURPOSE_ID
	);
	const otherIds = new Set(others.map((purpose) => purpose.id));
	const scored = Object.entries(gvl.stacks ?? {})
		.map(([key, stack]) => ({
			covered: stack.purposes.filter((id) => otherIds.has(id)),
			id: Number(key),
			stack,
		}))
		.filter((entry) => entry.covered.length >= 2)
		.sort((left, right) => right.covered.length - left.covered.length);
	const stacks: ConsentIabDisplayModel['data']['stacks'] = [];
	const assigned = new Set<number>();
	for (const { covered, id, stack } of scored) {
		const free = covered.filter((purposeId) => !assigned.has(purposeId));
		if (free.length >= 2) {
			stacks.push({
				description: stack.description,
				id,
				name: stack.name,
				purposes: others.filter((purpose) => free.includes(purpose.id)),
			});
			for (const purposeId of free) {
				assigned.add(purposeId);
			}
		}
	}
	const rest = others.filter((purpose) => !assigned.has(purpose.id));
	return { stacks, standalone: lead === undefined ? rest : [lead, ...rest] };
};

const toRow = function toRow(
	purpose: Purpose,
	kind: Exclude<ConsentIabDisplayRowKind, 'stack'>,
	toggle: ConsentIabDisplayToggle
): ConsentIabDisplayRow {
	return {
		description: purpose.description,
		hasConsentBasis:
			toggle !== 'purpose' ||
			purpose.neededByAdTechProviders === true ||
			purpose.vendors.some((vendor) => vendor.purposes.includes(purpose.id)),
		id: purpose.id,
		illustrations: purpose.illustrations,
		kind,
		locked: kind === 'special-purpose',
		name: purpose.name,
		testId: testIdFor(kind, purpose.id),
		toggle,
		vendors: purpose.vendors,
	};
};

/** What the folding banner draws for an IAB policy, besides the rows. */
export interface IabDisclosureModel {
	/** The rows, tabs and partner list, in the shape of the web display model. */
	readonly model: ConsentIabDisplayModel;
	/** Google's Additional Consent providers, listed apart from IAB vendors. */
	readonly adTechProviders: readonly NativeAdTechProvider[];
	/** Purposes every provider needs before native counts its consent. */
	readonly adTechProviderPurposeIds: readonly number[];
}

/**
 * Build the IAB preference centre from the snapshot.
 *
 * @param iab - `snapshot.iab`.
 * @returns The model, or `null` while no vendor list is served.
 */
export const buildIabDisclosure = function buildIabDisclosure(
	iab: NativeIABState | null | undefined
): IabDisclosureModel | null {
	const gvl = iab?.gvl;
	if (gvl === null || gvl === undefined) {
		return null;
	}
	const disclosure = iab?.disclosure ?? null;
	const language = disclosure?.language ?? 'EN';
	const vendors = restrictedVendors(gvl, disclosure);
	const customVendors = (iab?.customVendors ?? []).filter(
		(vendor) => !Object.hasOwn(gvl.vendors, vendor.id)
	);
	const providers = disclosure?.adTechProviders ?? [];
	const providerPurposeIds = disclosure?.adTechProviderPurposeIds ?? [];
	const purposes = processPurposes(
		gvl,
		vendors,
		customVendors,
		language,
		providers,
		providerPurposeIds
	);
	const specialPurposes = describe(
		gvl.specialPurposes,
		vendors,
		(vendor, id) => vendor.specialPurposes?.includes(id) ?? false,
		language
	);
	const specialFeatures = describe(
		gvl.specialFeatures,
		vendors,
		(vendor, id) => vendor.specialFeatures?.includes(id) ?? false,
		language
	);
	const features = describe(
		gvl.features,
		vendors,
		(vendor, id) => vendor.features?.includes(id) ?? false,
		language
	);
	const { stacks, standalone } = groupIntoStacks(gvl, purposes);
	const essentialRows = specialPurposes.map((purpose) =>
		toRow(purpose, 'special-purpose', 'none')
	);
	const essentialPartners = new Set(
		essentialRows.flatMap((row) => row.vendors.map((vendor) => vendor.id))
	);
	const allVendors = [
		...vendors.map(([id, vendor]) => mapGvlVendor(id, vendor, language)),
		...customVendors.map((vendor) => mapCustomVendor(vendor)),
	];
	const totalVendors = vendors.length + customVendors.length + providers.length;
	return {
		adTechProviderPurposeIds: providerPurposeIds,
		adTechProviders: providers,
		model: {
			consentRows: [
				...standalone.map((purpose) => toRow(purpose, 'purpose', 'purpose')),
				...stacks.map((stack) => ({
					description: stack.description,
					id: stack.id,
					kind: 'stack' as const,
					name: stack.name,
					purposes: stack.purposes.map((purpose) =>
						toRow(purpose, 'purpose', 'purpose')
					),
					testId: testIdFor('stack', stack.id),
				})),
				...specialFeatures.map((feature) =>
					toRow(feature, 'special-feature', 'special-feature')
				),
			],
			data: {
				features,
				isLoading: false,
				isReady: true,
				purposes,
				specialFeatures,
				specialPurposes,
				stacks,
				standalonePurposes: standalone,
				totalVendors,
			},
			essentialPartnerCount: essentialPartners.size,
			essentialRows,
			featureRows: features.map((feature) => toRow(feature, 'feature', 'none')),
			featuresStandardText: gvl.standardTexts?.features || null,
			isLoading: false,
			isReady: true,
			purposeTabCount:
				purposes.length +
				specialPurposes.length +
				specialFeatures.length +
				features.length,
			vendorTabCount: totalVendors,
			vendors: allVendors,
		},
	};
};
