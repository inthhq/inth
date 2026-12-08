/**
 * Snapshot-to-signal mappings for the consent runtime
 * (`create-solid-consent-context.ts`).
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentSnapshot } from '@inth/sdk/engine';
import type { InitOutput } from '@inth/sdk/schema/types';
import { resolveSessionLocation } from '@inth/sdk/session';

/** Translation, location, IAB and branding data derived from the policies session snapshot. */
export type SolidConsentDisplayData = Pick<
	InitOutput,
	| 'branding'
	| 'cmpId'
	| 'customVendors'
	| 'gvl'
	| 'gvlReference'
	| 'location'
	| 'translations'
>;

const DISPLAY_DATA_KEYS = [
	'branding',
	'cmpId',
	'customVendors',
	'gvl',
	'gvlReference',
	'location',
	'translations',
] as const;

/**
 * Keep the previous display data when every field is the same reference, so
 * components reading `useConsentInit()` don't re-render on kernel changes
 * that leave it alone.
 *
 * @internal
 */
export const reuseDisplayData = function reuseDisplayData(
	next: SolidConsentDisplayData | undefined,
	previous: SolidConsentDisplayData | undefined
): SolidConsentDisplayData | undefined {
	if (
		next &&
		previous &&
		DISPLAY_DATA_KEYS.every((key) => next[key] === previous[key])
	) {
		return previous;
	}
	return next;
};

const EMPTY_LOCATION: SolidConsentDisplayData['location'] = {
	countryCode: null,
	regionCode: null,
};

const EMPTY_TRANSLATIONS: SolidConsentDisplayData['translations'] = {
	language: 'en',
	translations: {} as SolidConsentDisplayData['translations']['translations'],
};

const translationsByLanguage = new Map<
	string,
	SolidConsentDisplayData['translations']
>([['en', EMPTY_TRANSLATIONS]]);

const wrappedTranslationsCache = new WeakMap<
	object,
	Map<string, SolidConsentDisplayData['translations']>
>();

const translationsFor = (
	language: string | undefined
): SolidConsentDisplayData['translations'] => {
	if (!language) {
		return EMPTY_TRANSLATIONS;
	}
	let cached = translationsByLanguage.get(language);
	if (!cached) {
		cached = { ...EMPTY_TRANSLATIONS, language };
		translationsByLanguage.set(language, cached);
	}
	return cached;
};

const reuseSnapshotTranslations = (
	snapshotTranslations: NonNullable<ConsentSnapshot['translations']>,
	language: string | undefined
): SolidConsentDisplayData['translations'] => {
	const resolvedLanguage = language ?? snapshotTranslations.language;
	if (resolvedLanguage === snapshotTranslations.language) {
		return snapshotTranslations as unknown as SolidConsentDisplayData['translations'];
	}
	let byLanguage = wrappedTranslationsCache.get(snapshotTranslations);
	if (!byLanguage) {
		byLanguage = new Map();
		wrappedTranslationsCache.set(snapshotTranslations, byLanguage);
	}
	let cached = byLanguage.get(resolvedLanguage);
	if (!cached) {
		cached = Object.freeze({
			language: resolvedLanguage,
			translations:
				snapshotTranslations.translations as SolidConsentDisplayData['translations']['translations'],
		});
		byLanguage.set(resolvedLanguage, cached);
	}
	return cached;
};

/** @internal */
export const snapshotToDisplayData = function snapshotToDisplayData(
	snapshot: ConsentSnapshot,
	iabState?: ConsentSnapshot['iab'],
	territory?: string | null
): SolidConsentDisplayData | undefined {
	const wording = snapshot.wording as { language?: string } | null;
	const language =
		wording?.language ??
		snapshot.overrides.language ??
		snapshot.translations?.language;
	const hasPolicy = snapshot.policy !== null;
	const location = resolveSessionLocation(territory, snapshot.location);
	if (!hasPolicy && !location && !iabState?.gvl && !snapshot.wording) {
		return undefined;
	}
	const translations = snapshot.translations?.translations
		? reuseSnapshotTranslations(snapshot.translations, language)
		: translationsFor(language);
	return {
		branding: snapshot.branding,
		cmpId: iabState?.cmpId ?? undefined,
		customVendors: iabState?.customVendors,
		gvl: iabState?.gvl ?? undefined,
		gvlReference: iabState?.gvlReference,
		location: location ?? EMPTY_LOCATION,
		translations,
	};
};
