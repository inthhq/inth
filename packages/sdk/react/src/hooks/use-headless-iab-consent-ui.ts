'use client';

import type { ConsentKernel, ConsentSnapshot, KernelIABState } from '@inth/sdk/engine';
import { resolveIABBannerSummary } from '@inth/sdk/iab/headless';
import type {
	HeadlessIABBannerAction,
	HeadlessIABDialogAction,
	HeadlessIABPreferenceTab,
} from '@inth/sdk/iab/headless';
import { useCallback, useContext, useMemo } from 'react';

import { IABContext } from '../context/iab-context';
import { useKernel } from '../use-kernel';
import { useKernelSelector } from '../use-kernel-selector';
import { useIABConsentManager } from './use-iab-manager';

const surfaceActions = new WeakMap<ConsentKernel, object>();

const beginIABSurfaceAction = (kernel: ConsentKernel): object => {
	const token = {};
	surfaceActions.set(kernel, token);
	return token;
};

const iabSaveRecorded = (
	before: {
		readonly authority: unknown;
		readonly pending: number | undefined;
		readonly revision: string | undefined;
		readonly tcString: string | null | undefined;
	},
	afterSnapshot: ConsentSnapshot,
	afterState: Readonly<KernelIABState> | null | undefined
): boolean => {
	if (afterState?.authority !== before.authority) {
		return true;
	}
	if (
		typeof afterState?.tcString === 'string' &&
		afterState.tcString.length > 0 &&
		(afterState.tcString !== before.tcString ||
			afterSnapshot.session?.revision !== before.revision ||
			afterSnapshot.session?.pending !== before.pending ||
			afterSnapshot.firstLayer === 'none')
	) {
		return true;
	}
	return false;
};

const runIABSave = async (
	iab: NonNullable<ReturnType<typeof useIABConsentManager>['iab']>,
	selection?: 'accept' | 'reject'
): Promise<boolean> => {
	try {
		if (selection === 'accept') {
			iab.acceptAll();
		} else if (selection === 'reject') {
			iab.rejectAll();
		}
		await iab.save();
		return true;
	} catch (error) {
		// oxlint-disable-next-line no-console -- Surface save diagnostic.
		console.error('[inth] Saving the IAB choice failed.', error);
		return false;
	}
};

const saveSessionIABSurface = async (
	kernel: ConsentKernel,
	iab: NonNullable<ReturnType<typeof useIABConsentManager>['iab']>,
	getHandle: () => { getState?: () => Readonly<KernelIABState> | null } | null,
	selection?: 'accept' | 'reject'
): Promise<void> => {
	const token = beginIABSurfaceAction(kernel);
	const beforeSnapshot = kernel.getSnapshot();
	const surface = beforeSnapshot.activeUI;
	const wasOpen = surface === 'banner' || surface === 'dialog';
	const beforeHandle = getHandle();
	const beforeState = beforeHandle?.getState?.();
	const before = {
		authority: beforeState?.authority ?? iab.authority,
		pending: beforeSnapshot.session?.pending,
		revision: beforeSnapshot.session?.revision,
		tcString: beforeState?.tcString ?? iab.tcString,
	};
	if (wasOpen) {
		kernel.set.activeUI('none');
	}
	let navigatedAway = false;
	const unsubscribe = kernel.subscribe((nextSnapshot) => {
		if (nextSnapshot.activeUI !== 'none') {
			navigatedAway = true;
		}
	});
	const ok = await runIABSave(iab, selection);
	unsubscribe();
	const afterSnapshot = kernel.getSnapshot();
	const afterState = (getHandle() ?? beforeHandle)?.getState?.();
	const recorded = ok && iabSaveRecorded(before, afterSnapshot, afterState);
	if (
		wasOpen &&
		!recorded &&
		!navigatedAway &&
		surfaceActions.get(kernel) === token &&
		afterSnapshot.activeUI === 'none'
	) {
		kernel.set.activeUI(surface);
	}
};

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
		const isTcfPolicy = useKernelSelector(
			(snap) =>
				snap.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true
		);
		const iabOwnsBanner = useKernelSelector(
			(snap) =>
				snap.policy?.adapters?.some((a) => a.kind === 'iab-tcf') === true &&
				snap.firstLayer === 'choice'
		);
		const bannerSummary = useMemo(() => resolveIABBannerSummary(iab), [iab]);

		const openBanner = useCallback<UseHeadlessIABConsentUIResult['openBanner']>(
			(options) => {
				beginIABSurfaceAction(kernel);
				setActiveUI('banner', options);
			},
			[kernel, setActiveUI]
		);

		const openDialog = useCallback<UseHeadlessIABConsentUIResult['openDialog']>(
			(options) => {
				beginIABSurfaceAction(kernel);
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
			beginIABSurfaceAction(kernel);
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
				await saveSessionIABSurface(
					kernel,
					iab,
					() => iabContext?.handle ?? null,
					selection
				);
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
