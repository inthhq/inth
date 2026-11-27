/**
 * Pure TCF vendor check evaluated as the second check of a contract-2 gate
 * declaration (`iab: { vendorId, purposes, legIntPurposes, specialFeatures }`).
 */

import type {
	GlobalVendorList,
	IABGateNeeds,
	PublisherRestriction,
} from '@inth/sdk-core';
import { CONSENT_ONLY_PURPOSES } from '@inth/sdk-schema/types';

export interface ConfirmedTcfSignals {
	readonly purposeConsents: Readonly<Record<number, boolean>>;
	readonly purposeLegitimateInterests: Readonly<Record<number, boolean>>;
	readonly vendorConsents: Readonly<Record<string, boolean>>;
	readonly vendorLegitimateInterests: Readonly<Record<string, boolean>>;
	readonly specialFeatureOptIns: Readonly<Record<number, boolean>>;
	readonly publisherRestrictions?: readonly PublisherRestriction[];
}

const registeredVendorId = (
	vendorId: number | string | undefined
): number | null => {
	if (vendorId === undefined) {
		return null;
	}
	const id = Number(vendorId);
	return Number.isSafeInteger(id) && id > 0 && String(id) === String(vendorId)
		? id
		: null;
};

interface LegalBases {
	consent: number[];
	legitimateInterest: number[];
}

const restrictionTypeFor = (
	restrictions: readonly PublisherRestriction[],
	vendorId: number,
	purposeId: number
): number | undefined => {
	let type: number | undefined;
	for (const restriction of restrictions) {
		if (
			restriction.purposeId === purposeId &&
			restriction.vendorIds.includes(vendorId)
		) {
			type =
				type === undefined || type === restriction.restrictionType
					? restriction.restrictionType
					: 0;
		}
	}
	return type;
};

const applyRestrictions = function applyRestrictions(
	needs: IABGateNeeds,
	restrictions: readonly PublisherRestriction[] | undefined,
	flexiblePurposes: readonly number[] | undefined
): LegalBases | null {
	const consent = [...(needs.purposes ?? [])];
	const legitimateInterest = [...(needs.legIntPurposes ?? [])];
	const vendorId = registeredVendorId(needs.vendorId);
	if (vendorId === null || !restrictions?.length) {
		return { consent, legitimateInterest };
	}
	const flexible = (id: number) => flexiblePurposes?.includes(id) === true;
	const bases: LegalBases = { consent: [], legitimateInterest: [] };
	for (const purposeId of consent) {
		const type = restrictionTypeFor(restrictions, vendorId, purposeId);
		if (type === 0) {
			return null;
		}
		if (type === 2) {
			if (!flexible(purposeId) || CONSENT_ONLY_PURPOSES.includes(purposeId)) {
				return null;
			}
			bases.legitimateInterest.push(purposeId);
		} else {
			bases.consent.push(purposeId);
		}
	}
	for (const purposeId of legitimateInterest) {
		const type = restrictionTypeFor(restrictions, vendorId, purposeId);
		if (type === 0) {
			return null;
		}
		if (type === 1) {
			if (!flexible(purposeId)) {
				return null;
			}
			bases.consent.push(purposeId);
		} else {
			bases.legitimateInterest.push(purposeId);
		}
	}
	return bases;
};

/** Evaluates TCF vendor, purpose, LI, special-feature, and restriction needs. */
export const evaluateTcfVendorNeeds = function evaluateTcfVendorNeeds(
	needs: IABGateNeeds,
	signals: ConfirmedTcfSignals,
	gvl: GlobalVendorList | null
): boolean {
	const vendorKey =
		needs.vendorId === undefined ? undefined : String(needs.vendorId);
	const declaration =
		vendorKey !== undefined &&
		gvl?.vendors &&
		Object.hasOwn(gvl.vendors, vendorKey)
			? gvl.vendors[vendorKey]
			: undefined;
	const bases = applyRestrictions(
		needs,
		signals.publisherRestrictions,
		declaration?.flexiblePurposes
	);
	if (!bases) {
		return false;
	}
	if (vendorKey !== undefined) {
		const needsLI = bases.legitimateInterest.length > 0;
		const needsConsent = !needsLI || bases.consent.length > 0;
		if (
			needsLI &&
			(!Object.hasOwn(signals.vendorLegitimateInterests, vendorKey) ||
				signals.vendorLegitimateInterests[vendorKey] !== true)
		) {
			return false;
		}
		if (
			needsConsent &&
			(!Object.hasOwn(signals.vendorConsents, vendorKey) ||
				signals.vendorConsents[vendorKey] !== true)
		) {
			return false;
		}
	}
	return (
		bases.consent.every(
			(id) =>
				Object.hasOwn(signals.purposeConsents, id) &&
				signals.purposeConsents[id] === true
		) &&
		bases.legitimateInterest.every(
			(id) =>
				Object.hasOwn(signals.purposeLegitimateInterests, id) &&
				signals.purposeLegitimateInterests[id] === true
		) &&
		(needs.specialFeatures ?? []).every(
			(id) =>
				Object.hasOwn(signals.specialFeatureOptIns, id) &&
				signals.specialFeatureOptIns[id] === true
		)
	);
};
