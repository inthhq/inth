import type { KernelActiveUI, KernelModel } from '@inth/sdk/engine';
import { resolveIABBannerSummary } from '@inth/sdk/iab/headless';
import type {
	HeadlessIABBannerAction,
	HeadlessIABBannerState as IABBannerSummary,
	HeadlessIABDialogAction,
	HeadlessIABPreferenceTab,
} from '@inth/sdk/iab/headless';
import { isSessionIABPolicy } from '@inth/sdk/session';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext } from '../../context';
import {
	useActiveUI,
	useModel,
	useResolvedPresentation,
	useSetActiveUI,
} from '../../hooks';
import {
	saveSessionIABSurface,
	supersedePendingIABSave,
} from '../../runtime/save-session-iab';
import { useIAB, useIABControls } from './use-iab';
import type { SolidIABState } from './use-iab';

export type {
	HeadlessIABBannerAction,
	HeadlessIABDialogAction,
	HeadlessIABPreferenceTab,
};

/** What the IAB banner shows, for a custom banner. */
export interface HeadlessIABBannerState {
	isVisible: boolean;
	isReady: boolean;
	vendorCount: number;
	displayItems: string[];
	remainingCount: number;
	scrollLock?: boolean;
}

/** What the IAB preference centre shows, for a custom dialog. */
export interface HeadlessIABDialogState {
	isVisible: boolean;
	isLoading: boolean;
	activeTab: HeadlessIABPreferenceTab;
	scrollLock?: boolean;
}

/**
 * The state and actions of {@link useHeadlessIABConsentUI}. State comes as
 * accessors, so a reader updates only where it calls one.
 */
export interface UseHeadlessIABConsentUIResult {
	activeUI: Accessor<KernelActiveUI>;
	model: Accessor<KernelModel | null>;
	iab: Accessor<SolidIABState | null>;
	isIABEnabled: Accessor<boolean>;
	banner: Accessor<HeadlessIABBannerState>;
	dialog: Accessor<HeadlessIABDialogState>;
	openBanner: (options?: { force?: boolean }) => void;
	openDialog: (options?: { tab?: HeadlessIABPreferenceTab }) => void;
	openPurposesDialog: () => void;
	openVendorsDialog: () => void;
	closeUI: () => void;
	acceptAll: () => Promise<void>;
	rejectAll: () => Promise<void>;
	savePreferences: () => Promise<void>;
	performBannerAction: (
		action: HeadlessIABBannerAction
	) => Promise<void> | void;
	performDialogAction: (
		action: HeadlessIABDialogAction
	) => Promise<void> | void;
}

/**
 * The summary the IAB banner lists: purposes, stacks and the partner
 * count. It updates when the vendor list changes, not on each switch.
 *
 * @internal
 */
export const useIABBannerSummary =
	function useIABBannerSummary(): Accessor<IABBannerSummary> {
		const context = useConsentContext();
		const gvl = createMemo(() => context.iabState()?.gvl ?? null);
		const gvlReference = createMemo(() => context.iabState()?.gvlReference);
		const customVendors = createMemo(() => context.iabState()?.customVendors);
		const adTechProviders = createMemo(
			() => context.iabState()?.adTechProviders
		);
		return createMemo(() =>
			resolveIABBannerSummary(
				{
					adTechProviders: adTechProviders(),
					customVendors: customVendors(),
					gvl: gvl(),
					gvlReference: gvlReference(),
				},
				{ maxItems: Number.POSITIVE_INFINITY }
			)
		);
	};

/**
 * State and actions for a custom IAB TCF banner and preference centre.
 * `IABConsentBanner` renders from the same state.
 *
 * It needs an `InthProvider` with `iab` set above it.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const ui = useHeadlessIABConsentUI();
 * <Show when={ui.banner().isVisible}>
 * 	<button onClick={() => ui.acceptAll()}>Accept all</button>
 * </Show>;
 * ```
 */
export const useHeadlessIABConsentUI =
	function useHeadlessIABConsentUI(): UseHeadlessIABConsentUIResult {
		const context = useConsentContext();
		const { kernel } = context;
		const kernelActiveUI = useActiveUI();
		const setActiveUI = useSetActiveUI();
		const model = useModel();
		const presentation = useResolvedPresentation();
		const iab = useIAB();
		const controls = useIABControls();
		const bannerSummary = useIABBannerSummary();

		const activeUI = createMemo<KernelActiveUI>(
			() => kernelActiveUI() ?? 'none'
		);
		const isIABEnabled = createMemo(() => context.iabState()?.enabled === true);
		const isTcfPolicy = createMemo(() =>
			isSessionIABPolicy(context.snapshot())
		);
		const iabOwnsBanner = createMemo(
			() =>
				isTcfPolicy() &&
				(context.snapshot().firstLayer === 'choice' ||
					context.iabState()?.askAgain === true)
		);
		const preferenceTab = createMemo(
			() => iab()?.preferenceCenterTab ?? 'purposes'
		);
		const isLoading = createMemo(() => !context.iabState()?.gvl);

		const banner = createMemo<HeadlessIABBannerState>(() => ({
			...bannerSummary(),
			isVisible: activeUI() === 'banner' && iabOwnsBanner() && isIABEnabled(),
			scrollLock: Boolean(
				presentation()?.prompt?.blockUntilChoice ??
				context.sessionSurface()?.blocking
			),
		}));
		const dialog = createMemo<HeadlessIABDialogState>(() => ({
			activeTab: preferenceTab(),
			isLoading: isLoading(),
			isVisible: activeUI() === 'dialog' && isTcfPolicy() && isIABEnabled(),
			scrollLock: presentation()?.preferences?.blocking ?? true,
		}));

		const openBanner: UseHeadlessIABConsentUIResult['openBanner'] = () => {
			supersedePendingIABSave(kernel);
			setActiveUI('banner');
		};
		const openDialog: UseHeadlessIABConsentUIResult['openDialog'] = (
			options
		) => {
			supersedePendingIABSave(kernel);
			if (options?.tab) {
				controls.setPreferenceCenterTab(options.tab);
			}
			setActiveUI('dialog');
		};
		const closeUI = () => {
			supersedePendingIABSave(kernel);
			setActiveUI('none');
		};

		// The surface closes in the click task and comes back when the CMP
		// recorded nothing, such as with no vendor list.
		const saveChoice = async (
			selection?: 'accept' | 'reject'
		): Promise<void> => {
			if (!context.runtime.iab) {
				return;
			}
			await saveSessionIABSurface(
				kernel,
				() => context.runtime.iab?.getState?.()?.tcString,
				async () => {
					await controls.whenReady();
					if (selection === 'accept') {
						controls.acceptAll();
					} else if (selection === 'reject') {
						controls.rejectAll();
					}
					await controls.save();
					return undefined;
				}
			);
		};
		const acceptAll = () => saveChoice('accept');
		const rejectAll = () => saveChoice('reject');
		const savePreferences = () => saveChoice();
		const openPurposesDialog = () => openDialog({ tab: 'purposes' });

		return {
			acceptAll,
			activeUI,
			banner,
			closeUI,
			dialog,
			iab,
			isIABEnabled,
			model,
			openBanner,
			openDialog,
			openPurposesDialog,
			openVendorsDialog: () => openDialog({ tab: 'vendors' }),
			performBannerAction: (action) => {
				if (action === 'accept') {
					return acceptAll();
				}
				if (action === 'reject') {
					return rejectAll();
				}
				return openPurposesDialog();
			},
			performDialogAction: (action) => {
				if (action === 'accept') {
					return acceptAll();
				}
				if (action === 'reject') {
					return rejectAll();
				}
				return savePreferences();
			},
			rejectAll,
			savePreferences,
		};
	};
