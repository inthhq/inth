/**
 * Narrows TCF purpose consents, AC strings, and encoded TC strings against the
 * session's category gates so `__tcfapi` and the vendor check never report a
 * purpose whose Inth category gate is closed.
 */

import type {
	GlobalVendorList,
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

const isCategoryGateOpen = (
	gates: ReadonlyMap<string, SnapshotGate>,
	purposeId: number,
	policy?: Pick<ClientPolicy, 'grantGranularity' | 'operations'> | null
): boolean => {
	const category = categoryForTcfPurpose(purposeId);
	if (category === null) {
		return false;
	}
	if (gates.get(`purpose:${category}`)?.open === true) {
		return true;
	}
	// Under per-operation granularity (e.g. `vendors: 'choice'`), accept-all
	// grants each site operation rather than the synthetic `purpose:<q>` key.
	if (policy?.grantGranularity[category] === 'operation') {
		const siteOps = policy.operations.filter(
			(op) => !op.synthetic && op.purposes.includes(category)
		);
		if (
			siteOps.length > 0 &&
			siteOps.every((op) => gates.get(op.key)?.open === true)
		) {
			return true;
		}
	}
	return false;
};

/** Why a gate closes when the grant behind it no longer stands. */
const LAPSED_REASONS: ReadonlySet<string> = new Set([
	'grant-expired',
	'grant-invalidated',
]);

const gateLapsed = (gate: SnapshotGate | undefined): boolean =>
	gate !== undefined &&
	!gate.open &&
	gate.reasons.some((reason) => LAPSED_REASONS.has(reason.kind));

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
	if (!result.narrowed) {
		return { consentData, narrowed: false };
	}
	return {
		consentData: {
			...consentData,
			purposeConsents: result.purposeConsents,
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

/**
 * Decodes `tcString` and narrows it against `gates`. When any consented purpose
 * has a closed category gate, re-encodes a matching TC string so callers never
 * receive more consent than the engine allows.
 *
 * `lapsed` reports that the consent behind the string expired or was
 * invalidated ({@link consentLapsed}). Nothing is re-encoded then: the caller
 * withdraws the string. `consentData` is the string as stored.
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
	if (consentLapsed(rawConsentData.purposeConsents, gates, policy)) {
		return {
			consentData: rawConsentData,
			lapsed: true,
			narrowed: false,
			tcString,
		};
	}
	const { consentData, narrowed } = narrowTCFConsentData(
		rawConsentData,
		gates,
		policy
	);
	if (!narrowed) {
		return { consentData, lapsed: false, narrowed: false, tcString };
	}
	const reencoded = await generateTCString(consentData, gvl, {
		cmpId: config.cmpId ?? decoded.cmpId,
		cmpVersion: config.cmpVersion ?? decoded.cmpVersion,
		consentLanguage: config.consentLanguage ?? decoded.consentLanguage,
		publisherCountryCode:
			config.publisherCountryCode ?? decoded.publisherCountryCode ?? 'US',
	});
	return { consentData, lapsed: false, narrowed: true, tcString: reencoded };
};
