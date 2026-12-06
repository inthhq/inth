import { getIABControls } from '@inth/sdk/engine';
import { computed } from 'vue';
import type { Ref } from 'vue';

// Imported from the sibling module (not `#imports`) to avoid a circular
// evaluation through the plain-Vue `#imports` shim.
import { useConsentInit } from './use-consent-init';
import {
	useConsentKernel,
	useConsentKernelContext,
} from './use-consent-kernel';
import { useIABPreferenceTab } from './use-iab-preference-tab';

export type IABPreferenceTab = 'purposes' | 'vendors';

export interface ConsentIABSelection {
	purposeConsents: Record<number, boolean>;
	purposeLegitimateInterests: Record<number, boolean>;
	vendorConsents: Record<string, boolean>;
	vendorLegitimateInterests: Record<string, boolean>;
	specialFeatureOptIns: Record<number, boolean>;
	preferenceCenterTab: IABPreferenceTab;
}

export type IABConsentSaveInput = 'all' | 'none' | ConsentIABSelection;

const setVueRefValue = function setVueRefValue<T>(target: Ref<T>, value: T) {
	target.value = value;
};

export const createDefaultIABSelection =
	function createDefaultIABSelection(): ConsentIABSelection {
		return {
			preferenceCenterTab: 'purposes',
			purposeConsents: {},
			purposeLegitimateInterests: {},
			specialFeatureOptIns: {},
			vendorConsents: {},
			vendorLegitimateInterests: {},
		};
	};

export const useConsentIABStore = function useConsentIABStore() {
	const context = useConsentKernelContext();
	const tab = useIABPreferenceTab();

	return computed<ConsentIABSelection>({
		get: () => {
			const iab = context.iabState.value;
			return {
				preferenceCenterTab: tab.value,
				purposeConsents: { ...(iab?.purposeConsents ?? {}) },
				purposeLegitimateInterests: {
					...(iab?.purposeLegitimateInterests ?? {}),
				},
				specialFeatureOptIns: { ...(iab?.specialFeatureOptIns ?? {}) },
				vendorConsents: { ...(iab?.vendorConsents ?? {}) },
				vendorLegitimateInterests: {
					...(iab?.vendorLegitimateInterests ?? {}),
				},
			};
		},
		set: (value) => {
			setVueRefValue(tab, value.preferenceCenterTab);
			const controls = context.iab ?? getIABControls(context.kernel);
			if (!controls) {
				return;
			}
			for (const [id, granted] of Object.entries(value.purposeConsents)) {
				controls.setPurposeConsent(Number(id), granted);
			}
			for (const [id, granted] of Object.entries(
				value.purposeLegitimateInterests
			)) {
				controls.setPurposeLegitimateInterest(Number(id), granted);
			}
			for (const [id, granted] of Object.entries(value.specialFeatureOptIns)) {
				controls.setSpecialFeatureOptIn(Number(id), granted);
			}
			for (const [id, granted] of Object.entries(value.vendorConsents)) {
				controls.setVendorConsent(id, granted);
			}
			for (const [id, granted] of Object.entries(
				value.vendorLegitimateInterests
			)) {
				controls.setVendorLegitimateInterest(id, granted);
			}
		},
	});
};

export const useConsentIABSelection =
	function useConsentIABSelection(): Ref<ConsentIABSelection> {
		const stored = useConsentIABStore();

		return computed({
			get: () => stored.value ?? createDefaultIABSelection(),
			set: (value) => {
				setVueRefValue(stored, value);
			},
		});
	};

/**
 * Save the visitor's IAB choice through `createSessionIAB` and encode its TC
 * string onto the policies session.
 */
export const useConsentIABSave = function useConsentIABSave() {
	const init = useConsentInit();
	const kernel = useConsentKernel();
	const selection = useConsentIABSelection();
	const preferenceTab = useIABPreferenceTab();
	const context = useConsentKernelContext();

	return async (
		input: IABConsentSaveInput,
		tab?: IABPreferenceTab
	): Promise<boolean> => {
		const controls = context.iab ?? getIABControls(kernel);
		await controls?.whenReady?.();
		if (controls !== (context.iab ?? getIABControls(kernel))) {
			throw new Error(
				'IAB action cancelled because the consent runtime changed.'
			);
		}

		if (!controls) {
			return false;
		}
		if (input === 'all' || input === 'none') {
			if (tab) {
				setVueRefValue(preferenceTab, tab);
			}
			if (input === 'all') {
				controls.acceptAll();
			} else {
				controls.rejectAll();
			}
			await controls.save();
			return true;
		}

		if (!init.value?.gvl) {
			return false;
		}
		setVueRefValue(selection, {
			...input,
			preferenceCenterTab: tab ?? input.preferenceCenterTab,
		});
		await controls.save();
		return true;
	};
};
