'use client';

import { resolveIABBannerSummary } from '@inth/sdk/iab/headless';
import type {
	HeadlessIABBannerAction,
	HeadlessIABDialogAction,
	HeadlessIABPreferenceTab,
} from '@inth/sdk/iab/headless';
import {
	isSessionIABPolicy,
	saveSessionIABSurface,
	supersedePendingIABSave,
} from '@inth/sdk/session';
import { useCallback, useContext, useMemo } from 'react';

import { IABContext } from '../context/iab-context';
import { useKernel } from '../use-kernel';
import { useKernelSelector } from '../use-kernel-selector';
import { useIABConsentManager } from './use-iab-manager';

export type {
	HeadlessIABBannerAction,
	HeadlessIABDialogAction,
	HeadlessIABPreferenceTab,
};

export interface HeadlessIABBannerState {
	isVisible: boolean;
	isReady: boolean;
	vendorCount: number;
	displayItems: string[];
	remainingCount: number;
	scrollLock?: boolean;
}

export interface HeadlessIABDialogState {
	isVisible: boolean;
	isLoading: boolean;
	activeTab: HeadlessIABPreferenceTab;
	scrollLock?: boolean;
}

export interface UseHeadlessIABConsentUIResult {
	activeUI: ReturnType<typeof useIABConsentManager>['activeUI'];
	model: ReturnType<typeof useIABConsentManager>['model'];
	iab: ReturnType<typeof useIABConsentManager>['iab'];
	isIABEnabled: boolean;
	banner: HeadlessIABBannerState;
	dialog: HeadlessIABDialogState;
	openBanner: (options?: { force?: boolean }) => void;
	openDialog: (options?: { tab?: HeadlessIABPreferenceTab }) => void;
	openPurposesDialog: () => void;
	openVendorsDialog: () => void;
	closeUI: () => void;
	acceptAll: () => Promise<void> | void;
	rejectAll: () => Promise<void> | void;
	savePreferences: () => Promise<void> | void;
	performBannerAction: (
		action: HeadlessIABBannerAction
	) => Promise<void> | void;
	performDialogAction: (
		action: HeadlessIABDialogAction
	) => Promise<void> | void;
}

export const useHeadlessIABConsentUI =
	function useHeadlessIABConsentUI(): UseHeadlessIABConsentUIResult {
		const {
			activeUI,
			model,
			iab,
			policyBanner: { blocking: policyBannerScrollLock },
			policyDialog: { blocking: policyDialogScrollLock },
			setActiveUI,
		} = useIABConsentManager();
		const isIABEnabled = Boolean(iab?.config.enabled);

		const kernel = useKernel();
		const iabContext = useContext(IABContext);
		const isTcfPolicy = useKernelSelector(isSessionIABPolicy);
		const asksAgain = iab?.askAgain === true;
		const iabOwnsBanner = useKernelSelector(
			(snap) =>
				isSessionIABPolicy(snap) && (snap.firstLayer === 'choice' || asksAgain)
		);
		const bannerSummary = useMemo(
			() =>
				resolveIABBannerSummary(iab, { maxItems: Number.POSITIVE_INFINITY }),
			[iab]
		);

		const openBanner = useCallback<UseHeadlessIABConsentUIResult['openBanner']>(
			(options) => {
				supersedePendingIABSave(kernel);
				setActiveUI('banner', options);
			},
			[kernel, setActiveUI]
		);

		const openDialog = useCallback<UseHeadlessIABConsentUIResult['openDialog']>(
			(options) => {
				supersedePendingIABSave(kernel);
				if (options?.tab) {
					iab?.setPreferenceCenterTab(options.tab);
				}
				setActiveUI('dialog');
			},
			[iab, kernel, setActiveUI]
		);

		const openPurposesDialog = useCallback(() => {
			openDialog({ tab: 'purposes' });
		}, [openDialog]);

		const openVendorsDialog = useCallback(() => {
			openDialog({ tab: 'vendors' });
		}, [openDialog]);

		const closeUI = useCallback(() => {
			supersedePendingIABSave(kernel);
			setActiveUI('none');
		}, [kernel, setActiveUI]);

		// The surface closes in the click task and comes back if the CMP
		// recorded nothing (e.g., GVL unavailable or session rejected the save).
		// Closing via `kernel.set.activeUI('none')` rather than `showConsentSurface`
		// avoids flashing the banner while the TC string is encoding from the dialog.
		const saveChoice = useCallback(
			async (selection?: 'accept' | 'reject'): Promise<void> => {
				if (!iab) {
					return;
				}
				const beforeHandle = iabContext?.handle ?? null;
				await saveSessionIABSurface({
					fallbackBefore: {
						authority: iab.authority,
						tcString: iab.tcString,
					},
					getState: () => (iabContext?.handle ?? beforeHandle)?.getState?.(),
					kernel,
					save: async () => {
						if (selection === 'accept') {
							iab.acceptAll();
						} else if (selection === 'reject') {
							iab.rejectAll();
						}
						await iab.save();
						return undefined;
					},
				});
			},
			[iab, iabContext, kernel]
		);

		const acceptAll = useCallback<UseHeadlessIABConsentUIResult['acceptAll']>(
			() => saveChoice('accept'),
			[saveChoice]
		);

		const rejectAll = useCallback<UseHeadlessIABConsentUIResult['rejectAll']>(
			() => saveChoice('reject'),
			[saveChoice]
		);

		const savePreferences = useCallback<
			UseHeadlessIABConsentUIResult['savePreferences']
		>(() => saveChoice(), [saveChoice]);

		const performBannerAction = useCallback<
			UseHeadlessIABConsentUIResult['performBannerAction']
		>(
			(action) => {
				switch (action) {
					case 'accept':
						return acceptAll();
					case 'reject':
						return rejectAll();
					case 'customize':
						return openPurposesDialog();
					default:
						return undefined;
				}
			},
			[acceptAll, openPurposesDialog, rejectAll]
		);

		const performDialogAction = useCallback<
			UseHeadlessIABConsentUIResult['performDialogAction']
		>(
			(action) => {
				switch (action) {
					case 'accept':
						return acceptAll();
					case 'reject':
						return rejectAll();
					case 'customize':
						return savePreferences();
					default:
						return undefined;
				}
			},
			[acceptAll, rejectAll, savePreferences]
		);

		return {
			acceptAll,
			activeUI,
			banner: {
				...bannerSummary,
				isVisible: activeUI === 'banner' && iabOwnsBanner && isIABEnabled,
				scrollLock: policyBannerScrollLock,
			},
			closeUI,
			dialog: {
				activeTab: iab?.preferenceCenterTab ?? 'purposes',
				isLoading: Boolean(iab?.isLoadingGVL || !iab?.gvl),
				isVisible: activeUI === 'dialog' && isTcfPolicy && isIABEnabled,
				scrollLock: policyDialogScrollLock,
			},
			iab,
			isIABEnabled,
			model,
			openBanner,
			openDialog,
			openPurposesDialog,
			openVendorsDialog,
			performBannerAction,
			performDialogAction,
			rejectAll,
			savePreferences,
		};
	};
