'use client';

import type { ActiveUI, ConsentPresentation } from '@inth/sdk/engine';
import { useCallback, useMemo } from 'react';

import { useHeadlessConsentUI } from '../component-hooks/use-headless-consent-ui';
import { useActiveUI, useModel, useSetActiveUI } from '../hooks';
import { useIAB } from '../iab-provider';
import { useKernelSelector } from '../use-kernel-selector';
import { useResolvedPresentation } from './use-resolved-presentation';

export const useIABConsentManager = function useIABConsentManager(
	overrides?: ConsentPresentation
) {
	const activeUI = useActiveUI();
	const model = useModel();
	const presentation = useResolvedPresentation();
	const { banner: baseBanner, dialog: baseDialog } =
		useHeadlessConsentUI(overrides);
	const setKernelActiveUI = useSetActiveUI();
	const language = useKernelSelector(
		(snap) =>
			(snap.wording as { language?: string } | null | undefined)?.language ??
			snap.overrides.language ??
			snap.translations?.language
	);
	const iab = useIAB();
	const setActiveUI = useCallback(
		(ui: ActiveUI, _options?: { force?: boolean }) => {
			setKernelActiveUI(ui);
		},
		[setKernelActiveUI]
	);

	const bannerBlocking =
		presentation?.prompt?.blockUntilChoice ??
		overrides?.prompt?.blockUntilChoice ??
		baseBanner.blocking;
	const dialogBlocking =
		presentation?.preferences?.blocking ??
		overrides?.preferences?.blocking ??
		true;

	const policyBanner = useMemo(
		() =>
			bannerBlocking === baseBanner.blocking
				? baseBanner
				: { ...baseBanner, blocking: bannerBlocking },
		[bannerBlocking, baseBanner]
	);
	const policyDialog = useMemo(
		() =>
			dialogBlocking === baseDialog.blocking
				? baseDialog
				: { ...baseDialog, blocking: dialogBlocking },
		[dialogBlocking, baseDialog]
	);

	return {
		activeUI: (activeUI ?? 'none') as ActiveUI,
		iab,
		/** The active language, for text direction. */
		language,
		model,
		policyBanner,
		policyDialog,
		setActiveUI,
	};
};
