/**
 * Maps IAB TCF purposes (1–11) to Inth consent categories on a policy-packs
 * session. A category is granted only when ALL of its consent purposes are
 * granted; legitimate interest grants nothing in the engine.
 */

import type { AllConsentNames } from '@inth/sdk-core';
import type { ConsentSession } from '@inth/sdk-core/session';

export const TCF_PURPOSE_CATEGORIES: Readonly<
	Record<AllConsentNames, readonly number[]>
> = Object.freeze({
	experience: [5, 6],
	functionality: [10, 11],
	marketing: [2, 3, 4],
	measurement: [7, 8, 9],
	necessary: [1],
});

const PURPOSE_TO_CATEGORY: Readonly<Record<number, AllConsentNames>> =
	Object.freeze({
		1: 'necessary',
		10: 'functionality',
		11: 'functionality',
		2: 'marketing',
		3: 'marketing',
		4: 'marketing',
		5: 'experience',
		6: 'experience',
		7: 'measurement',
		8: 'measurement',
		9: 'measurement',
	});

/** Returns the Inth category for a TCF purpose id (1–11), or `null`. */
export const categoryForTcfPurpose = function categoryForTcfPurpose(
	purposeId: number
): AllConsentNames | null {
	return PURPOSE_TO_CATEGORY[purposeId] ?? null;
};

/**
 * Derives Inth category grants from TCF purpose consents alone.
 * A category is granted only when every TCF purpose mapped to it is `true`.
 * Legitimate interest grants nothing in the engine.
 */
export const tcfPurposesToCategories = function tcfPurposesToCategories(
	purposeConsents: Readonly<Record<number, boolean>>
): Record<AllConsentNames, boolean> {
	return {
		experience: TCF_PURPOSE_CATEGORIES.experience.every(
			(id) => purposeConsents[id] === true
		),
		functionality: TCF_PURPOSE_CATEGORIES.functionality.every(
			(id) => purposeConsents[id] === true
		),
		marketing: TCF_PURPOSE_CATEGORIES.marketing.every(
			(id) => purposeConsents[id] === true
		),
		measurement: TCF_PURPOSE_CATEGORIES.measurement.every(
			(id) => purposeConsents[id] === true
		),
		necessary: TCF_PURPOSE_CATEGORIES.necessary.every(
			(id) => purposeConsents[id] === true
		),
	};
};

/**
 * Builds the `session.save({ draft })` map for a custom TCF save from the
 * session envelope's enabled purpose switches.
 */
export const buildSessionDraftFromPurposes =
	function buildSessionDraftFromPurposes(
		envelope: ConsentSession['envelope'],
		purposeConsents: Readonly<Record<number, boolean>>
	): Map<string, boolean> {
		const categories = tcfPurposesToCategories(purposeConsents);
		const draft = new Map<string, boolean>();
		if (!envelope) {
			return draft;
		}
		for (const control of envelope.controls) {
			if (control.kind !== 'purpose-switch' || control.disabled === true) {
				continue;
			}
			const purpose = control.purposes?.[0];
			if (purpose && purpose in categories) {
				draft.set(control.id, categories[purpose as AllConsentNames]);
			}
		}
		return draft;
	};
