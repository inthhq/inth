/**
 * Reads `iab-tcf` and `iab-gpp` adapter entries from a resolved policy.
 */

import type {
	AdditionalConsentConfig,
	PublisherRestriction,
	SnapshotAdapter,
} from '@inth/sdk-core';

export interface PolicyTcfAdapterOptions {
	cmpId: number;
	cmpVersion?: number;
	publisherCountryCode?: string;
	vendors?: number[];
	publisherRestrictions?: PublisherRestriction[];
	additionalConsent?: AdditionalConsentConfig;
}

/** Extracts `iab-tcf` adapter options from resolved policy adapters, or `null`. */
export const findTcfAdapter = function findTcfAdapter(
	adapters: readonly SnapshotAdapter[] | undefined
): PolicyTcfAdapterOptions | null {
	const entry = adapters?.find((a) => a.kind === 'iab-tcf');
	if (!entry) {
		return null;
	}
	const opts = entry.options as Partial<PolicyTcfAdapterOptions> | undefined;
	if (typeof opts?.cmpId !== 'number') {
		return null;
	}
	return {
		additionalConsent: opts.additionalConsent,
		cmpId: opts.cmpId,
		cmpVersion: opts.cmpVersion,
		publisherCountryCode: opts.publisherCountryCode,
		publisherRestrictions: opts.publisherRestrictions,
		vendors: opts.vendors,
	};
};

/** Whether resolved policy adapters carry `iab-gpp`. */
export const hasGppAdapter = function hasGppAdapter(
	adapters: readonly SnapshotAdapter[] | undefined
): boolean {
	return adapters?.some((a) => a.kind === 'iab-gpp') === true;
};
