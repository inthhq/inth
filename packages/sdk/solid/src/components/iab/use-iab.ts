import { getIABControls } from '@inth/sdk/engine';
import type { KernelIABState, NonIABVendor } from '@inth/sdk/engine';
import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext } from '../../context';
import { useIABPreferenceTab } from './use-iab-preference-tab';

/**
 * The CMP's edits and saves. Each call goes to the CMP mounted at that
 * moment, so the functions stay valid when the handle changes. Before a
 * CMP mounts they do nothing.
 */
export interface IABControls {
	setPreferenceCenterTab: (tab: HeadlessIABPreferenceTab) => void;
	setVendorConsent: (vendorId: string | number, value: boolean) => void;
	setVendorLegitimateInterest: (
		vendorId: string | number,
		value: boolean
	) => void;
	setPurposeConsent: (purposeId: number, value: boolean) => void;
	setPurposeLegitimateInterest: (purposeId: number, value: boolean) => void;
	/** Object to a purpose's legitimate interest, for it and its vendors. */
	setPurposeObjection: (purposeId: number, objected: boolean) => void;
	setSpecialFeatureOptIn: (featureId: number, value: boolean) => void;
	/** Set consent for a Google ad tech provider (Additional Consent). */
	setAdTechProviderConsent: (providerId: number, value: boolean) => void;
	acceptAll: () => void;
	rejectAll: () => void;
	/** Encode the selection as a TC string and send the choice. */
	save: () => Promise<void>;
	/**
	 * Resolves once the CMP's code has loaded. An edit made earlier is
	 * dropped, so await this before `acceptAll()` or `rejectAll()`.
	 *
	 * @throws {Error} When the provider's runtime changed while it loaded.
	 */
	whenReady: () => Promise<void>;
}

/** The IAB state and controls `useHeadlessIABConsentUI().iab()` returns. */
export interface SolidIABState extends KernelIABState, IABControls {
	config: {
		enabled: boolean;
		cmpId: number | null;
	};
	isLoadingGVL: boolean;
	nonIABVendors: NonIABVendor[];
	preferenceCenterTab: HeadlessIABPreferenceTab;
}

/**
 * The CMP's edits and saves, as stable functions.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useIABControls = function useIABControls(): IABControls {
	const context = useConsentContext();
	const preferenceTab = useIABPreferenceTab();
	// The runtime's own handle, not the signal: a click reads the CMP
	// mounted now, also before the signal's next flush.
	const handle = () => context.runtime.iab ?? getIABControls(context.kernel);
	const whenReady = async (): Promise<void> => {
		const before = handle();
		await before?.whenReady?.();
		if (before !== handle()) {
			throw new Error(
				'IAB action cancelled because the consent runtime changed.'
			);
		}
	};
	return {
		acceptAll: () => handle()?.acceptAll(),
		rejectAll: () => handle()?.rejectAll(),
		save: async () => {
			await whenReady();
			await handle()?.save();
		},
		setAdTechProviderConsent: (providerId, value) =>
			handle()?.setAdTechProviderConsent?.(providerId, value),
		setPreferenceCenterTab: (tab) => preferenceTab.request(tab),
		setPurposeConsent: (purposeId, value) =>
			handle()?.setPurposeConsent(purposeId, value),
		setPurposeLegitimateInterest: (purposeId, value) =>
			handle()?.setPurposeLegitimateInterest(purposeId, value),
		setPurposeObjection: (purposeId, objected) =>
			handle()?.setPurposeObjection?.(purposeId, objected),
		setSpecialFeatureOptIn: (featureId, value) =>
			handle()?.setSpecialFeatureOptIn(featureId, value),
		setVendorConsent: (vendorId, value) =>
			handle()?.setVendorConsent(vendorId, value),
		setVendorLegitimateInterest: (vendorId, value) =>
			handle()?.setVendorLegitimateInterest(vendorId, value),
		whenReady,
	};
};

/**
 * The IAB state with its controls, or `null` while no CMP is mounted: IAB
 * is not configured, or the visitor's policy has no `iab-tcf` adapter.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useIAB = function useIAB(): Accessor<SolidIABState | null> {
	const context = useConsentContext();
	const controls = useIABControls();
	const preferenceTab = useIABPreferenceTab();
	return createMemo(() => {
		const state = context.iabState();
		if (!state) {
			return null;
		}
		return {
			...state,
			...controls,
			config: { cmpId: state.cmpId, enabled: state.enabled },
			isLoadingGVL: state.enabled && !state.gvl,
			nonIABVendors: state.customVendors,
			preferenceCenterTab: preferenceTab.requested() ?? 'purposes',
		};
	});
};
