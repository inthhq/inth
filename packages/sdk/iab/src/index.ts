/**
 * `@inth/sdk/iab` — IAB TCF 2.4 module for the Inth consent session.
 *
 * Mounts on a policies session (or its kernel), installs `window.__tcfapi`,
 * fetches the Global Vendor List (GVL), encodes TCF 2.4 strings via lazy-loaded
 * `@iabtechlabtcf/core`, and syncs TCF adapter records with the session.
 */

import type {
	AdditionalConsentConfig,
	CMPApi,
	ConsentKernel,
	GlobalVendorList,
	KernelIABState,
	NonIABVendor,
	PublisherRestriction,
} from '@inth/sdk-core';

import { createSessionIAB } from './session/create-session-iab';
import {
	assertValidCmpId,
	createCmpIdError,
	isValidCmpId,
} from './tcf/cmp-id.model';
import { clearGVLCache, fetchGVL } from './tcf/fetch-gvl.api';
import {
	iabPurposesToInthConsents,
	inthConsentsToIabPurposes,
} from './tcf/purpose-mapping.model';

export {
	createSessionIAB,
	type CreateSessionIABOptions,
} from './session/create-session-iab';
export {
	TCF_PURPOSE_CATEGORIES,
	categoryForTcfPurpose,
	tcfPurposesToCategories,
} from './session/category-mapping.model';
export {
	findTcfAdapter,
	hasGppAdapter,
	type PolicyTcfAdapterOptions,
} from './session/tcf-adapter-options.model';

export interface CreateIABOptions {
	kernel: ConsentKernel;
	/**
	 * CMP ID assigned by IAB Europe at CMP registration. An integer from 2 to
	 * 4095. Required: a TC String encodes it in a 12-bit field, and strings for
	 * unregistered providers are not valid TCF signals.
	 */
	cmpId: number;
	/**
	 * CMP version reported in the TC String and `__tcfapi`. Defaults to the
	 * major of the `@inth/sdk/iab` package version.
	 */
	cmpVersion?: number;
	/** Filter GVL to a specific vendor allowlist. */
	vendors?: number[];
	/** Non-IAB vendors declared by the publisher. */
	customVendors?: NonIABVendor[];
	/**
	 * Google ad tech providers that are not on the GVL. The preference center
	 * lists each one with its privacy policy, and `__tcfapi` returns an
	 * Additional Consent string (`addtlConsent`) beside every TC string.
	 * Providers count as consented only with consent to TCF purposes 1, 3
	 * and 4.
	 */
	additionalConsent?: AdditionalConsentConfig;
	/** Publisher country code (ISO 3166-1 alpha-2). Default: 'US'. */
	publisherCountryCode?: string;
	/**
	 * Ignored: Inth always encodes IsServiceSpecific=1.
	 *
	 * @deprecated TCF requires IsServiceSpecific=1. Group-specific scope is
	 * also encoded as 1. Passing `false` logs a warning once and has no
	 * other effect.
	 */
	isServiceSpecific?: boolean;
	/**
	 * Publisher restrictions encoded into every TC string this CMP saves and
	 * applied when Inth gates IAB scripts.
	 */
	publisherRestrictions?: PublisherRestriction[];
	/** Retained for caller compatibility; policies sessions own persistence. */
	persistence?: boolean;
	/**
	 * Pre-loaded GVL. When supplied, skips the network fetch. Accepts
	 * `null` to explicitly disable IAB mode (non-IAB region).
	 */
	gvl?: GlobalVendorList | null;
	/**
	 * Override the GVL endpoint. Default: `gvl.inth.app`.
	 */
	gvlUrl?: string;
}

/**
 * Provider-facing IAB configuration accepted by {@link iab}.
 *
 * The framework provider supplies the consent kernel when it mounts the
 * runtime module.
 */
export type IABUserConfig = Omit<CreateIABOptions, 'cmpId' | 'kernel'> & {
	/**
	 * CMP ID assigned by IAB Europe at CMP registration. Hosted providers can
	 * omit this when the backend returns the ID during initialization.
	 * Supplying a value that is not a registered ID is rejected here rather
	 * than at save time.
	 */
	cmpId?: number;
};

/** Configuration returned by {@link iab} for framework providers. */
export interface IABProviderConfig extends IABUserConfig {
	/** Enables the IAB addon in the framework provider. */
	enabled: true;
}

/**
 * Enables IAB TCF support for a framework consent provider.
 *
 * @throws {Error} When `cmpId` is present but is not a registered CMP ID.
 */
const createIABProviderConfig = function createIABProviderConfig(
	config: IABUserConfig
): IABProviderConfig {
	if (config.cmpId !== undefined && !isValidCmpId(config.cmpId)) {
		throw createCmpIdError(config.cmpId);
	}
	return {
		...config,
		enabled: true,
	};
};

export { createIABProviderConfig as iab };
export { initializeIABStub, destroyIABStub } from './tcf/initialize-iab-stub';
export { CONSENT_ONLY_PURPOSES } from '@inth/sdk-schema/types';
export {
	PUBLISHER_RESTRICTION_TYPES,
	PublisherRestrictionError,
	validatePublisherRestrictions,
} from './tcf/publisher-restrictions.model';
export type { PublisherRestrictionContext } from './tcf/publisher-restrictions.model';

/** Handle returned by `createIAB` and `createSessionIAB`. */
export interface IABHandle {
	/** Wait for GVL loading and CMP setup. Rejects if setup could not complete. */
	whenReady: () => Promise<void>;
	/** Tear down the CMP API + stub and disconnect subscriptions. */
	dispose: () => void;
	/** The underlying CMP API instance (for advanced consumers). */
	readonly cmpApi: CMPApi | null;
	/** Set consent for a registered or custom vendor by ID. */
	setVendorConsent: (vendorId: string | number, value: boolean) => void;
	/** Set legitimate interest for a registered or custom vendor. */
	setVendorLegitimateInterest: (
		vendorId: string | number,
		value: boolean
	) => void;
	/** Set consent for a specific IAB purpose (1–11). */
	setPurposeConsent: (purposeId: number, value: boolean) => void;
	/** Set legitimate interest for an IAB purpose. */
	setPurposeLegitimateInterest: (purposeId: number, value: boolean) => void;
	/** Object to legitimate interest for an IAB purpose (`true`), or withdraw (`false`). */
	setPurposeObjection: (purposeId: number, objected: boolean) => void;
	/** Opt in/out of a special feature (1 = geo, 2 = device ID). */
	setSpecialFeatureOptIn: (featureId: number, value: boolean) => void;
	/** Set consent for a Google ad tech provider listed for Additional Consent. */
	setAdTechProviderConsent: (providerId: number, value: boolean) => void;
	/** Grant vendor, purpose, LI, and special-feature consent for the active scope. */
	acceptAll: () => void;
	/** Turn off every vendor, purpose, LI, special-feature, and ad tech provider signal. */
	rejectAll: () => void;
	/** Encode the current state as a TCF 2.4 string. */
	generateTCString: () => Promise<string>;
	/** Generate the TC string and persist the choice through the session. */
	save: () => Promise<void>;
	/** Current TCF store state on a policies session (or `null` when not applicable). */
	getState?: () => Readonly<KernelIABState> | null;
	/** Subscribe to TCF store state changes on a policies session. */
	subscribe?: (listener: () => void) => () => void;
}

/**
 * Mounts the IAB TCF runtime against a policies session kernel: installs
 * `__tcfapi`, loads the vendor list, and encodes TC Strings from session state.
 *
 * @throws {Error} When `cmpId` is not a registered CMP ID.
 */
export const createIAB = function createIAB(
	options: CreateIABOptions
): IABHandle {
	assertValidCmpId(options.cmpId);
	return createSessionIAB(options);
};

export type {
	CMPApi,
	GlobalVendorList,
	NonIABVendor,
	PublisherRestriction,
} from '@inth/sdk-core';
export {
	type HeadlessIABBannerAction,
	type HeadlessIABBannerState,
	type HeadlessIABDialogAction,
	type HeadlessIABDialogData,
	type HeadlessIABDialogState,
	type HeadlessIABPreferenceTab,
	type HeadlessIABProcessedFeature,
	type HeadlessIABProcessedPurpose,
	type HeadlessIABProcessedSpecialFeature,
	type HeadlessIABProcessedStack,
	type HeadlessIABProcessedVendor,
	type HeadlessIABStateInput,
	type HeadlessIABVendorId,
	type ProcessedFeature,
	type ProcessedGVLData,
	type ProcessedPurpose,
	type ProcessedSpecialFeature,
	type ProcessedStack,
	type ProcessedVendor,
	processGVLForDialog,
} from './headless';
/**
 * Convenience re-exports so consumers writing custom IAB flows don't
 * need to thread through `@inth/sdk/iab`'s internal subpaths.
 */
export {
	inthConsentsToIabPurposes,
	clearGVLCache,
	fetchGVL,
	iabPurposesToInthConsents,
};
