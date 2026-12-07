/**
 * Narrows TCF purpose consents, AC strings, and encoded TC strings against the
 * session's category gates so `__tcfapi` and the vendor check never report a
 * purpose whose Inth category gate is closed.
 */

import type {
	AllConsentNames,
	GlobalVendorList,
	PublisherRestriction,
	SnapshotGate,
	TCFConsentData,
} from '@inth/sdk-core';
import type { ClientPolicy } from '@inth/sdk-core/session';
import { AD_TECH_PROVIDER_PURPOSES } from '@inth/sdk-schema/types';

import {
	decodeAdditionalConsent,
	encodeAdditionalConsent,
} from '../tcf/additional-consent-codec.model';
import { decodeTCString, generateTCString } from '../tcf/tc-string.model';
import type { TCStringConfig } from '../tcf/tc-string.model';
import { categoryForTcfPurpose } from './category-mapping.model';

/** Why a gate closes when the grant behind it no longer stands. */
const LAPSED_REASONS: ReadonlySet<string> = new Set([
	'grant-expired',
	'grant-invalidated',
]);

/** Why a gate closes because processing is actively withheld. */
const WITHHELD_REASONS: ReadonlySet<string> = new Set([
	'migrated-denial',
	'objected',
	'prohibited',
	'right-exercised',
	'signal-active',
]);

const gateLapsed = (gate: SnapshotGate | undefined): boolean =>
	gate !== undefined &&
	!gate.open &&
	gate.reasons.some((reason) => LAPSED_REASONS.has(reason.kind));

const gateWithheld = (gate: SnapshotGate | undefined): boolean =>
	gate !== undefined &&
	!gate.open &&
	gate.reasons.some((reason) => WITHHELD_REASONS.has(reason.kind));

const isCategoryGateOpen = (
	gates: ReadonlyMap<string, SnapshotGate>,
	purposeId: number,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): boolean => {
	const category = categoryForTcfPurpose(purposeId);
	if (category === null) {
		return false;
	}
	const siteOps = policy?.operations.filter(
		(op) => !op.synthetic && op.purposes.includes(category)
	);
	if (gates.get(`purpose:${category}`)?.open === true) {
		// Under purpose granularity, a right or GPC binding can close a site
		// operation without targeting the synthetic `purpose:<q>` gate. A
		// multi-purpose site op closed only for `no-grant` (from a refused
		// sibling purpose) does not close this granted purpose.
		return !siteOps?.some((op) => gateWithheld(gates.get(op.key)));
	}
	// Under per-operation granularity (e.g. `vendors: 'choice'`), accept-all
	// grants each site operation rather than the synthetic `purpose:<q>` key.
	if (policy?.grantGranularity[category] === 'operation') {
		if (
			siteOps &&
			siteOps.length > 0 &&
			siteOps.every((op) => gates.get(op.key)?.open === true)
		) {
			return true;
		}
	}
	return false;
};

/**
 * Whether any gate is closed for a post-encoding withholding, lapse, or hold
 * reason (anything other than an ordinary `no-grant` refusal already captured
 * when the TC string was encoded).
 */
export const hasPostEncodingGateClosure = function hasPostEncodingGateClosure(
	gates: ReadonlyMap<string, SnapshotGate>
): boolean {
	for (const gate of gates.values()) {
		if (
			!gate.open &&
			gate.reasons.some((reason) => reason.kind !== 'no-grant')
		) {
			return true;
		}
	}
	return false;
};

const isCategoryWithheld = (
	category: AllConsentNames,
	gates: ReadonlyMap<string, SnapshotGate>,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): boolean => {
	if (gateWithheld(gates.get(`purpose:${category}`))) {
		return true;
	}
	if (
		policy?.operations.some(
			(op) =>
				!op.synthetic &&
				op.purposes.includes(category) &&
				gateWithheld(gates.get(op.key))
		)
	) {
		return true;
	}
	return false;
};

/**
 * Whether a consented TCF purpose sits under a category whose grant has
 * lapsed: it expired, or the policy invalidated it.
 *
 * A lapse differs from a refusal. The visitor did not narrow their choice;
 * the whole confirmation behind the TC string stopped standing, with its
 * vendor consents, legitimate interests and special-feature opt-ins. The
 * string is withdrawn whole, not narrowed by purpose.
 */
export const consentLapsed = function consentLapsed(
	purposeConsents: Readonly<Record<number, boolean>>,
	gates: ReadonlyMap<string, SnapshotGate>,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): boolean {
	for (const [key, value] of Object.entries(purposeConsents)) {
		const category = value === true ? categoryForTcfPurpose(Number(key)) : null;
		if (category === null) {
			continue;
		}
		if (gateLapsed(gates.get(`purpose:${category}`))) {
			return true;
		}
		if (
			policy?.grantGranularity[category] === 'operation' &&
			policy.operations.some(
				(op) =>
					!op.synthetic &&
					op.purposes.includes(category) &&
					gateLapsed(gates.get(op.key))
			)
		) {
			return true;
		}
	}
	return false;
};

/**
 * Sets any TCF purpose whose Inth category gate is closed to `false`.
 * Reports `narrowed: true` when at least one consented purpose was cleared.
 */
export const narrowPurposeConsents = function narrowPurposeConsents(
	purposeConsents: Readonly<Record<number, boolean>>,
	gates: ReadonlyMap<string, SnapshotGate>,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): { purposeConsents: Record<number, boolean>; narrowed: boolean } {
	const out: Record<number, boolean> = { ...purposeConsents };
	let narrowed = false;
	for (const [key, value] of Object.entries(purposeConsents)) {
		const id = Number(key);
		if (value === true && !isCategoryGateOpen(gates, id, policy)) {
			out[id] = false;
			narrowed = true;
		}
	}
	return { narrowed, purposeConsents: out };
};

/** Narrows a `TCFConsentData` payload against the session's category gates. */
export const narrowTCFConsentData = function narrowTCFConsentData(
	consentData: TCFConsentData,
	gates: ReadonlyMap<string, SnapshotGate>,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): { consentData: TCFConsentData; narrowed: boolean } {
	const result = narrowPurposeConsents(
		consentData.purposeConsents,
		gates,
		policy
	);
	const narrowedCategories = new Set<AllConsentNames>();
	if (result.narrowed) {
		for (const [key, value] of Object.entries(consentData.purposeConsents)) {
			const id = Number(key);
			if (value === true && result.purposeConsents[id] === false) {
				const category = categoryForTcfPurpose(id);
				if (category !== null) {
					narrowedCategories.add(category);
				}
			}
		}
	}
	const purposeLegitimateInterests: Record<number, boolean> = {
		...consentData.purposeLegitimateInterests,
	};
	let liNarrowed = false;
	for (const [key, value] of Object.entries(
		consentData.purposeLegitimateInterests
	)) {
		if (value !== true) {
			continue;
		}
		const id = Number(key);
		if (isCategoryGateOpen(gates, id, policy)) {
			continue;
		}
		const category = categoryForTcfPurpose(id);
		if (
			category === null ||
			narrowedCategories.has(category) ||
			isCategoryWithheld(category, gates, policy)
		) {
			purposeLegitimateInterests[id] = false;
			liNarrowed = true;
		}
	}
	if (!result.narrowed && !liNarrowed) {
		return { consentData, narrowed: false };
	}
	return {
		consentData: {
			...consentData,
			purposeConsents: result.purposeConsents,
			purposeLegitimateInterests,
		},
		narrowed: true,
	};
};

/**
 * Narrows a Google Additional Consent (ACv2) string against narrowed TCF
 * purpose consents: Google requires consent to purposes 1, 3 and 4.
 */
export const narrowAdditionalConsent = function narrowAdditionalConsent(
	acString: string | undefined,
	purposeConsents: Readonly<Record<number, boolean>>
): string | undefined {
	if (!acString) {
		return undefined;
	}
	const decoded = decodeAdditionalConsent(acString);
	if (!decoded) {
		return undefined;
	}
	const allowed = AD_TECH_PROVIDER_PURPOSES.every(
		(id) => purposeConsents[id] === true
	);
	if (allowed) {
		return acString;
	}
	return encodeAdditionalConsent({
		consented: [],
		disclosed: decoded.disclosed,
	});
};

/**
 * Drops providers Google no longer lists from a stored AC string, consented
 * and disclosed alike. `listed` is the provider list as it loaded now;
 * without one the string is returned as it is.
 */
export const pruneAdditionalConsent = function pruneAdditionalConsent(
	acString: string | undefined,
	listed: readonly { id: number }[] | undefined
): string | undefined {
	if (!acString || listed === undefined) {
		return acString;
	}
	const decoded = decodeAdditionalConsent(acString);
	if (!decoded) {
		return undefined;
	}
	const ids = new Set(listed.map((provider) => provider.id));
	return encodeAdditionalConsent({
		consented: decoded.consented.filter((id) => ids.has(id)),
		disclosed: decoded.disclosed.filter((id) => ids.has(id)),
	});
};

const toStringMap = (
	record: Readonly<Record<number, boolean>>
): Record<string, boolean> =>
	Object.fromEntries(
		Object.entries(record).map(([id, value]) => [String(id), value])
	);

const listedPublisherRestrictions = (
	restrictions: readonly PublisherRestriction[] | undefined,
	vendors: GlobalVendorList['vendors'] | undefined
): PublisherRestriction[] | undefined =>
	restrictions
		?.map((restriction) => ({
			...restriction,
			vendorIds: restriction.vendorIds.filter((id) =>
				Object.hasOwn(vendors ?? {}, id)
			),
		}))
		.filter((restriction) => restriction.vendorIds.length > 0);

/**
 * Decodes `tcString` and narrows it against `gates`. When any consented purpose
 * has a closed category gate, or legitimate interest is held for a withheld
 * purpose, re-encodes a matching TC string under the held string's day and
 * vendor list version so callers never receive more consent than the engine
 * allows.
 *
 * `lapsed` reports that the consent behind the string expired or was
 * invalidated ({@link consentLapsed}). `policyVersionChanged` reports that the
 * TCF policy version moved on since the string was confirmed, so its encoding
 * rules changed and it must not be narrowed. In either case nothing is
 * re-encoded: the caller withdraws the string. `consentData` is the string as
 * stored.
 */
export const narrowStoredTCString = async function narrowStoredTCString(
	tcString: string,
	gates: ReadonlyMap<string, SnapshotGate>,
	gvl: GlobalVendorList,
	config: Partial<TCStringConfig>,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): Promise<{
	tcString: string;
	consentData: TCFConsentData;
	narrowed: boolean;
	lapsed: boolean;
	policyVersionChanged: boolean;
}> {
	const decoded = await decodeTCString(tcString);
	const rawConsentData: TCFConsentData = {
		publisherRestrictions: decoded.publisherRestrictions,
		purposeConsents: { ...decoded.purposeConsents },
		purposeLegitimateInterests: { ...decoded.purposeLegitimateInterests },
		specialFeatureOptIns: { ...decoded.specialFeatureOptIns },
		vendorConsents: toStringMap(decoded.vendorConsents),
		vendorLegitimateInterests: toStringMap(decoded.vendorLegitimateInterests),
		vendorsDisclosed: toStringMap(decoded.vendorsDisclosed),
	};
	const lapsed = consentLapsed(rawConsentData.purposeConsents, gates, policy);
	const policyVersionChanged = decoded.policyVersion !== gvl.tcfPolicyVersion;
	if (lapsed || policyVersionChanged) {
		return {
			consentData: rawConsentData,
			lapsed,
			narrowed: false,
			policyVersionChanged,
			tcString,
		};
	}
	const { consentData, narrowed } = narrowTCFConsentData(
		rawConsentData,
		gates,
		policy
	);
	if (!narrowed) {
		return {
			consentData,
			lapsed: false,
			narrowed: false,
			policyVersionChanged: false,
			tcString,
		};
	}
	const reencoded = await generateTCString(
		{
			...consentData,
			publisherRestrictions: listedPublisherRestrictions(
				consentData.publisherRestrictions,
				gvl.vendors
			),
		},
		{ ...gvl, vendorListVersion: decoded.vendorListVersion },
		{
			cmpId: config.cmpId ?? decoded.cmpId,
			cmpVersion: config.cmpVersion ?? decoded.cmpVersion,
			confirmedAt: Math.min(decoded.lastUpdated.getTime(), Date.now()),
			consentLanguage: config.consentLanguage ?? decoded.consentLanguage,
			publisherCountryCode:
				config.publisherCountryCode ?? decoded.publisherCountryCode ?? 'US',
		}
	);
	return {
		consentData,
		lapsed: false,
		narrowed: true,
		policyVersionChanged: false,
		tcString: reencoded,
	};
};
