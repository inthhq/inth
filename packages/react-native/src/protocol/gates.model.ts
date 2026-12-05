/**
 * The gate reads and commands the native cores have beyond categories: a
 * service or operation's gate (web's `has`), an IAB vendor's or Google ad
 * tech provider's committed answer, the person's age, and the vendors the
 * app declared in code (web's `vendors` option).
 */

import type { AllConsentNames } from './consent-vocabulary.model';

/** The answer of a synchronous gate read. */
export interface NativeGateAnswer {
	readonly allowed: boolean;
}

/** A `has()` target as it crosses the bridge: one of the three keys. */
export interface NativeHasTarget {
	readonly purpose?: string;
	readonly service?: string;
	readonly operation?: string;
}

/** The legal basis an IAB vendor check reads. */
export const IAB_LEGAL_BASES = ['consent', 'legitimateInterest'] as const;

/** One of {@link IAB_LEGAL_BASES}. */
export type IABLegalBasis = (typeof IAB_LEGAL_BASES)[number];

/**
 * What the app knows of the person's age, in whole years. Web's `SiteAge`:
 * `unknown`, or a half-open range with at least one bound.
 */
export type SiteAge =
	| 'unknown'
	| { readonly atLeast?: number; readonly below?: number };

/** {@link SiteAge} on the bridge: `{}` is `unknown`. */
export interface NativeAgeInput {
	readonly atLeast?: number;
	readonly below?: number;
}

/** A vendor the app declared in code. Web's `codeVendors` switch list entry. */
export interface CodeVendor {
	/** The service id `has({ service })` reads. */
	readonly id: string;
	readonly name: string;
	/** The category whose gate the vendor follows. */
	readonly category: AllConsentNames;
	readonly description: string | null;
	readonly privacyPolicyUrl: string | null;
	/** Listed without a switch: declared disabled, or `necessary`. */
	readonly disabled: boolean;
}

/** The `getCodeVendors()` payload. */
export interface NativeCodeVendors {
	readonly vendors: readonly CodeVendor[];
}

/** The `saveCodeVendors()` argument: on or off by vendor id. */
export interface NativeCodeVendorDecisions {
	readonly vendors: Readonly<Record<string, boolean>>;
}

/** The `saveCodeVendors()` result. */
export interface NativeCodeVendorsSaved {
	readonly ok: boolean;
}
