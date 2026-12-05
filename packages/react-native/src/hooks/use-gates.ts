/**
 * Native gate reads beyond categories (IAB vendors, Google ad tech providers),
 * the person's age, and the vendors the app declared in code.
 */

import { useCallback } from 'react';

import type {
	CodeVendor,
	ConsentSnapshot,
	IABLegalBasis,
	SiteAge,
} from '../protocol';
import { useConsentClient } from '../provider/consent-client-context';
import { useConsentSelector } from './use-consent-selector';
import { useActiveConsentSession } from './use-consent-session';

/**
 * Whether the committed TC String allows an IAB vendor a purpose, with the
 * publisher's restrictions and expiry applied: Swift `isIABAllowed`, Kotlin
 * `isIabAllowed`. Use it to gate an ad SDK per vendor. `false` outside an IAB
 * policy. `useVendorConsent` reads the unsaved draft instead.
 *
 * @param vendorId - The vendor's GVL ID.
 * @param purposeId - The IAB purpose, 1-11.
 * @param basis - `consent` (default) or `legitimateInterest`.
 * @returns `true` while the committed decision allows it.
 */
export const useIABVendorAllowed = function useIABVendorAllowed(
	vendorId: number,
	purposeId: number,
	basis: IABLegalBasis = 'consent'
): boolean {
	const client = useConsentClient();
	const select = useCallback(
		(_snapshot: ConsentSnapshot) =>
			client.isIABAllowed(vendorId, purposeId, basis),
		[basis, client, purposeId, vendorId]
	);
	return useConsentSelector(select);
};

/**
 * Whether the committed Google Additional Consent string allows an ad tech
 * provider. `useAdTechProviderConsent` reads the unsaved draft instead.
 *
 * @param providerId - Google's provider ID.
 * @returns `true` while the committed decision allows it.
 */
export const useAdTechProviderAllowed = function useAdTechProviderAllowed(
	providerId: number
): boolean {
	const client = useConsentClient();
	const select = useCallback(
		(_snapshot: ConsentSnapshot) => client.isAdTechProviderAllowed(providerId),
		[client, providerId]
	);
	return useConsentSelector(select);
};

/**
 * Tell the core what the app knows of the person's age, as web's
 * `set.age`. Gates read closed until the policy for that age arrives.
 * Under contract 2 it goes to the provider's session, which `useHas` and the
 * consent screens read; otherwise to the native core.
 *
 * @returns A stable function taking `'unknown'` or `{ atLeast?, below? }` in
 *   whole years.
 */
export const useSetAge = function useSetAge(): (age: SiteAge) => Promise<void> {
	const client = useConsentClient();
	const session = useActiveConsentSession();
	return useCallback(
		(age: SiteAge) =>
			session === null ? client.setAge(age) : session.setAge(age),
		[client, session]
	);
};

/** What {@link useCodeVendors} returns. */
export interface CodeVendorsHandle {
	/** The vendors the app declared in code, as the core accepted them. */
	readonly vendors: readonly CodeVendor[];
	/** Ids the person switched off on this device. */
	readonly refusedServices: readonly string[];
	/** Switch vendors on or off on this device. Resolves `true` once stored. */
	readonly save: (
		decisions: Readonly<Record<string, boolean>>
	) => Promise<boolean>;
}

const selectRefused = (snapshot: ConsentSnapshot): readonly string[] =>
	snapshot.refusedServices;

/**
 * The switches for vendors declared in code (web's `vendors` option), for
 * your own preferences screen. `has({ service: id })` reads each one.
 *
 * @returns The vendors, the ones switched off, and `save`.
 */
export const useCodeVendors = function useCodeVendors(): CodeVendorsHandle {
	const client = useConsentClient();
	const refusedServices = useConsentSelector(selectRefused);
	const vendors = client.getCodeVendors();
	const save = useCallback(
		(decisions: Readonly<Record<string, boolean>>) =>
			client.saveCodeVendors(decisions),
		[client]
	);
	return { refusedServices, save, vendors };
};
