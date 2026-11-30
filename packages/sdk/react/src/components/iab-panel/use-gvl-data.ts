'use client';

import { processGVLForDialog } from '@inth/sdk/iab/headless';
import type { HeadlessIABDialogData } from '@inth/sdk/iab/headless';
import { useMemo } from 'react';

import { useIAB } from '~/iab-provider';
import { useKernelSelector } from '~/use-kernel-selector';

/**
 * Processed GVL data for the IAB Consent Dialog.
 * @public
 */
export type GVLData = HeadlessIABDialogData;

/**
 * Hook to process GVL (Global Vendor List) data into UI-friendly format.
 *
 * @remarks
 * React wrapper around the framework-agnostic headless processor from
 * `@inth/sdk/iab/headless`.
 * @public
 */
export const useGVLData = function useGVLData(): GVLData {
	const iabState = useIAB();
	const language = useKernelSelector(
		(snap) =>
			(snap.wording as { language?: string } | null | undefined)?.language ??
			snap.overrides.language ??
			snap.translations?.language
	);

	return useMemo(
		() => processGVLForDialog(iabState && { ...iabState, language }),
		[iabState, language]
	);
};
