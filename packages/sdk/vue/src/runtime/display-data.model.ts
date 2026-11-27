/**
 * Snapshot-to-ref mappings shared by the consent runtime
 * (`create-vue-consent-kernel-context.ts`) and the Nuxt plugin's deferred
 * context (`deferred/create-deferred-context.ts`). Kept apart from the
 * runtime, which imports all of it, so the first-load chunk can use them.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentSnapshot, KernelActiveUI } from '@inth/sdk/engine';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import type { InitOutput } from '@inth/sdk/schema/types';

/** Translation, location and branding data for Vue components. Policy lives in the kernel snapshot. */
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
 * that leave it alone (opening the dialog, a save, a privacy signal).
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

/** @internal */
export const snapshotToDisplayData = function snapshotToDisplayData(
	snapshot: ConsentSnapshot,
	iabStateOverride?: ConsentSnapshot['iab']
): VueConsentDisplayData | undefined {
	const iabState =
		snapshot.contract === 2 ? (iabStateOverride ?? null) : snapshot.iab;
	if (!snapshot.location && !snapshot.translations && !iabState?.gvl) {
		return undefined;
	}
	return {
		branding: snapshot.branding,
		cmpId: iabState?.cmpId ?? undefined,
		customVendors: iabState?.customVendors,
		gvl: iabState?.gvl ?? undefined,
		gvlReference: iabState?.gvlReference,
		location: snapshot.location ?? EMPTY_LOCATION,
		translations: snapshot.translations ?? EMPTY_TRANSLATIONS,
	};
};
