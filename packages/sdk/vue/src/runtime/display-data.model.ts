/**
 * Snapshot-to-ref mappings shared by the consent runtime
 * (`create-vue-consent-kernel-context.ts`) and the Nuxt plugin's deferred
 * context (`deferred/create-deferred-context.ts`).
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentSnapshot, KernelActiveUI } from '@inth/sdk/engine';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import type { InitOutput } from '@inth/sdk/schema/types';

import { resolveSessionLocation } from './session-state.model';

/** Translation, location, IAB and branding data derived from the policies session snapshot. */
export type VueConsentDisplayData = Pick<
	InitOutput,
	| 'branding'
	| 'cmpId'
	| 'customVendors'
	| 'gvl'
	| 'gvlReference'
	| 'location'
	| 'translations'
>;

/**
 * `null` is the Vue config's name for the kernel's `'none'`, kept so
 * `useConsentActiveUI()` reads as before. `'banner'` and `'dialog'` are
 * the kernel's own names.
 *
 * @internal
 */
export const toKernelActiveUI = function toKernelActiveUI(
	ui: ConsentActiveUI
): KernelActiveUI {
	return ui ?? 'none';
};

/** @internal */
export const toVueActiveUI = function toVueActiveUI(
	ui: KernelActiveUI
): ConsentActiveUI {
	return ui === 'none' ? null : ui;
};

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
	next: VueConsentDisplayData | undefined,
	previous: VueConsentDisplayData | undefined
): VueConsentDisplayData | undefined {
	if (
		next &&
		previous &&
		DISPLAY_DATA_KEYS.every((key) => next[key] === previous[key])
	) {
		return previous;
	}
	return next;
};

const EMPTY_LOCATION: VueConsentDisplayData['location'] = {
	countryCode: null,
	regionCode: null,
};

const EMPTY_TRANSLATIONS: VueConsentDisplayData['translations'] = {
	language: 'en',
	translations: {} as VueConsentDisplayData['translations']['translations'],
};

const translationsByLanguage = new Map<
	string,
	VueConsentDisplayData['translations']
>([['en', EMPTY_TRANSLATIONS]]);

const wrappedTranslationsCache = new WeakMap<
	object,
	Map<string, VueConsentDisplayData['translations']>
>();

const translationsFor = (
	language: string | undefined
): VueConsentDisplayData['translations'] => {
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
): VueConsentDisplayData['translations'] => {
	const resolvedLanguage = language ?? snapshotTranslations.language;
	if (resolvedLanguage === snapshotTranslations.language) {
		return snapshotTranslations as unknown as VueConsentDisplayData['translations'];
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
			translations: snapshotTranslations.translations as VueConsentDisplayData['translations']['translations'],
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
): VueConsentDisplayData | undefined {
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
