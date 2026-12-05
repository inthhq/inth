/**
 * The words an IAB disclosure is allowed to use, and nothing else.
 *
 * The strings are `iab.preferenceCenter`, `iab.common`, `iab.banner` and
 * `iab.app` in `packages/sdk/translations/src/translations/en.ts`, copied
 * rather than imported: that bundle is a runtime dependency of the web
 * surfaces and this package ships without one. The banner reads the bundle
 * the snapshot carries ({@link iabCopyFromBundle}) and falls back to this
 * English.
 *
 * `{count}` stays a placeholder in the templates rather than becoming a
 * function, so an override keeps the same hole to fill and one interpolation
 * rule covers every count on the surface.
 *
 * Three counts are spelled out here instead -- how many purposes, special
 * purposes, and features one partner claims. The web builds that line inline in
 * `vendor-list.tsx` with its own singular and plural, and there is no key for it
 * in the bundle to copy, so the mirror writes the same words the same way.
 *
 * @packageDocumentation
 */

/** Every string one disclosure renders. */
export interface ConsentIabCopy {
	/** Label for the grant-everything action. */
	readonly acceptAll: string;
	/** Label for the control that leaves the disclosure without saving. */
	readonly close: string;
	/** Heading over the partners that are absent from the GVL. */
	readonly customPartners: string;
	/** Body of the disclosure, under its heading. */
	readonly description: string;
	/** Heading of the locked essential-functions section. */
	readonly essentialTitle: string;
	/** Heading over a partner's claimed features. */
	readonly features: string;
	/**
	 * Explains that features only serve the purposes the subject chooses. Shown
	 * when the model carries no `featuresStandardText`.
	 */
	readonly featuresDescription: string;
	/** Heading of the informational features section. */
	readonly featuresTitle: string;
	/** Heading over the partners that are registered with the TCF. */
	readonly iabVendors: string;
	/** Heading of the legitimate-interest leg of a partner's disclosure. */
	readonly legitimateInterest: string;
	/** Short form of that basis, in a partner row's badge. */
	readonly legitimateInterestShort: string;
	/** Label for the action that objects to a legitimate-interest claim. */
	readonly objectButton: string;
	/** What that action reads once the objection is held. */
	readonly objected: string;
	/** How many partners claim a row, in the row's own meta line. */
	readonly partners: string;
	/** What a reader hears for a stack whose switches are split. */
	readonly partiallyEnabled: string;
	/** The purposes tab, and the heading over a partner's consent claims. */
	readonly purposes: string;
	/** Label for the deny-everything action. */
	readonly rejectAll: string;
	/** The right a subject holds over a legitimate-interest claim. */
	readonly rightToObject: string;
	/** Label for the action that writes the whole selection. */
	readonly saveSettings: string;
	/** Heading over a partner's claimed special features. */
	readonly specialFeatures: string;
	/** Heading over a partner's claimed special purposes. */
	readonly specialPurposes: string;
	/** Heading of the disclosure. */
	readonly title: string;
	/** The vendors tab. */
	readonly vendors: string;
	/** First layer: what it opens with, with `{partnerCount}`. */
	readonly bannerDescription: string;
	/** First layer: the line after a capped list of purpose names, with `{count}`. */
	readonly andMore: string;
	/** First layer: the legitimate-interest notice. */
	readonly legitimateInterestNotice: string;
	/** First layer: that consent covers this app only. */
	readonly scope: string;
	/** First layer: the link that unfolds onto the partner list, with `{count}`. */
	readonly partnersLink: string;
	/** First layer: the action that unfolds the preference centre. */
	readonly customize: string;
	/** Heading over Google's Additional Consent providers. */
	readonly adTechProvidersHeading: string;
	/** What a provider switch means, beside the provider list. */
	readonly adTechProvidersNotice: string;
	/** A partner's privacy policy link. */
	readonly privacyPolicy: string;
	/** Where and how long choices are stored, with `{days}`. */
	readonly consentStorage: string;
}

/** The English the web surfaces ship. */
export const ENGLISH_IAB_COPY: ConsentIabCopy = {
	acceptAll: 'Accept All',
	adTechProvidersHeading: 'Google Ad Tech Providers',
	adTechProvidersNotice:
		'Google works with these ad tech providers outside the IAB framework. Your consent reaches a provider only if you switch it on and also allow device storage and personalised advertising.',
	andMore: 'And {count} more...',
	bannerDescription:
		'We and our {partnerCount} partners store and/or access information on your device and process personal data, such as unique identifiers and browsing data, for this app, to:',
	close: 'Close',
	consentStorage:
		"Your choices are stored on this device, in the app's standard settings storage under IABTCF keys, for up to {days} days. The storage duration is refreshed when you update your choices.",
	customPartners: 'Custom Partners',
	customize: 'Customize',
	description:
		'Customize your privacy settings here. You can choose which types of cookies and tracking technologies you allow.',
	essentialTitle: 'Essential Functions (Required)',
	features: 'Features',
	featuresDescription:
		'These means of processing can be used solely in pursuit of one or several purposes for which you are given a choice in this notice.',
	featuresTitle: 'Features',
	iabVendors: 'IAB Registered Vendors',
	legitimateInterest: 'Legitimate Interest',
	legitimateInterestNotice:
		'Some partners claim a legitimate interest to process your data. You have the right to object to this processing, customize your choices, and withdraw your consent at any time.',
	legitimateInterestShort: 'Leg. Interest',
	objectButton: 'Object',
	objected: 'Objected',
	partiallyEnabled: 'Partially enabled',
	partners: '{count} partners',
	partnersLink: '{count} partners',
	privacyPolicy: 'Privacy Policy',
	purposes: 'Purposes',
	rejectAll: 'Reject All',
	rightToObject:
		'You have the right to object to processing based on legitimate interest.',
	saveSettings: 'Save Settings',
	scope:
		'Your consent applies only to this app and will not affect other services.',
	specialFeatures: 'Special Features',
	specialPurposes: 'Special Purposes',
	title: 'Privacy Settings',
	vendors: 'Vendors',
};

/** Copy a host passes in, on top of the English. */
export type ConsentIabCopyOverrides = Partial<ConsentIabCopy>;

/**
 * Fill a `{count}` template.
 *
 * @param template - Copy carrying a `{count}` placeholder.
 * @param count - Number to put in its place.
 * @returns The line as the subject reads it.
 */
export const withCount = function withCount(
	template: string,
	count: number
): string {
	return template.replace('{count}', String(count));
};

/**
 * A heading with the size of the list beside it, the way both tabs and both
 * partner legs write theirs: `Purposes (11)`.
 *
 * @param label - The heading's own word.
 * @param count - How many entries follow it.
 * @returns The label and its count.
 */
export const withTotal = function withTotal(
	label: string,
	count: number
): string {
	return `${label} (${String(count)})`;
};

/**
 * The meta line under a partner's name: how many of each TCF object it claims.
 *
 * It mirrors the string `vendor-list.tsx` builds -- `4 purposes, 2 special, 1
 * feature` -- including the way it drops a clause that is empty and leaves
 * `special` unpluralised.
 *
 * @param counts - How many of each object the partner claims.
 * @param counts.features - Claimed features.
 * @param counts.purposes - Claimed purposes.
 * @param counts.specialPurposes - Claimed special purposes.
 * @returns The clause, without a trailing comma.
 */
export const partnerClaims = function partnerClaims(counts: {
	features: number;
	purposes: number;
	specialPurposes: number;
}): string {
	const parts = [
		`${String(counts.purposes)} ${counts.purposes === 1 ? 'purpose' : 'purposes'}`,
	];

	if (counts.specialPurposes > 0) {
		parts.push(`, ${String(counts.specialPurposes)} special`);
	}

	if (counts.features > 0) {
		parts.push(
			`, ${String(counts.features)} ${counts.features === 1 ? 'feature' : 'features'}`
		);
	}

	return parts.join('');
};

/**
 * Resolve the copy one disclosure renders.
 *
 * @param overrides - Strings the host wants to write itself.
 * @returns Every string, with the English under any hole.
 */
export const resolveIabCopy = function resolveIabCopy(
	overrides?: ConsentIabCopyOverrides
): ConsentIabCopy {
	if (overrides === undefined) {
		return ENGLISH_IAB_COPY;
	}

	return { ...ENGLISH_IAB_COPY, ...overrides };
};

/** The `iab` group of a translations bundle, every string optional. */
interface IabBundle {
	readonly app?: Record<string, string | undefined>;
	readonly banner?: Record<string, string | undefined>;
	readonly common?: Record<string, string | undefined>;
	readonly preferenceCenter?: {
		readonly description?: string;
		readonly title?: string;
		readonly features?: Record<string, string | undefined>;
		readonly purposeItem?: Record<string, string | undefined>;
		readonly specialPurposes?: Record<string, string | undefined>;
		readonly tabs?: Record<string, string | undefined>;
		readonly vendorList?: Record<string, string | undefined>;
	};
}

/**
 * The disclosure's words from the snapshot's translations bundle (its `iab`
 * group, as `@inth/sdk/translations` ships it), English where the bundle has
 * none. The native `app` strings win over the web `banner` ones: they talk
 * about an app, not a website.
 *
 * @param translations - `snapshot.translations?.translations`.
 * @returns Every string the IAB banner renders.
 */
export const iabCopyFromBundle = function iabCopyFromBundle(
	translations: unknown
): ConsentIabCopy {
	const source = translations as
		| { iab?: IabBundle; common?: Record<string, string | undefined> }
		| null
		| undefined;
	const bundle = source?.iab ?? {};
	const common = source?.common ?? {};
	const center = bundle.preferenceCenter ?? {};
	const list = center.vendorList ?? {};
	const item = center.purposeItem ?? {};
	const app = bundle.app ?? {};
	const banner = bundle.banner ?? {};
	const iabCommon = bundle.common ?? {};
	const tabs = center.tabs ?? {};
	const pick = (value: string | undefined, fallback: string): string =>
		typeof value === 'string' && value.trim() !== '' ? value : fallback;
	const en = ENGLISH_IAB_COPY;
	return {
		acceptAll: pick(iabCommon.acceptAll, en.acceptAll),
		adTechProvidersHeading: pick(
			list.adTechProvidersHeading,
			en.adTechProvidersHeading
		),
		adTechProvidersNotice: pick(
			list.adTechProvidersNotice,
			en.adTechProvidersNotice
		),
		andMore: pick(banner.andMore, en.andMore),
		bannerDescription: pick(app.description, en.bannerDescription),
		close: pick(common.close, en.close),
		consentStorage: pick(app.consentStorage, en.consentStorage),
		customPartners: pick(list.customVendorsHeading, en.customPartners),
		customize: pick(iabCommon.customize, en.customize),
		description: pick(center.description, en.description),
		essentialTitle: pick(center.specialPurposes?.title, en.essentialTitle),
		features: pick(list.features, en.features),
		featuresDescription: pick(
			center.features?.description,
			en.featuresDescription
		),
		featuresTitle: pick(center.features?.title, en.featuresTitle),
		iabVendors: pick(list.iabVendorsHeading, en.iabVendors),
		legitimateInterest: pick(item.legitimateInterest, en.legitimateInterest),
		legitimateInterestNotice: pick(
			banner.legitimateInterestNotice,
			en.legitimateInterestNotice
		),
		legitimateInterestShort: pick(
			list.legitimateInterest,
			en.legitimateInterestShort
		),
		objectButton: pick(item.objectButton, en.objectButton),
		objected: pick(item.objected, en.objected),
		partiallyEnabled: en.partiallyEnabled,
		partners: pick(item.partners, en.partners),
		partnersLink: pick(banner.partnersLink, en.partnersLink),
		privacyPolicy: pick(list.privacyPolicy, en.privacyPolicy),
		purposes: pick(tabs.purposes, en.purposes),
		rejectAll: pick(iabCommon.rejectAll, en.rejectAll),
		rightToObject: pick(item.rightToObject, en.rightToObject),
		saveSettings: pick(iabCommon.saveSettings, en.saveSettings),
		scope: pick(app.scopeServiceSpecific, en.scope),
		specialFeatures: pick(list.specialFeatures, en.specialFeatures),
		specialPurposes: pick(list.specialPurposes, en.specialPurposes),
		title: pick(banner.title, en.title),
		vendors: pick(tabs.vendors, en.vendors),
	};
};
