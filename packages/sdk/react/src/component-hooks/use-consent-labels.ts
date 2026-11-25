'use client';

import type { PreferenceControl, PresentationAction } from '@inth/sdk/engine';
import {
	resolveActionLabels,
	resolvePreferenceControlLabels,
} from '@inth/sdk/engine';
import { useMemo } from 'react';

import { useSessionSurface } from '../context/session-surface-context';
import { useTranslations } from './use-translations';

/** Labels for the controls a consent surface renders. */
export interface ConsentLabels {
	/** Button label for each action in `actionGroups`. */
	actions: Record<PresentationAction, string>;
	/** Label for each entry in `preferenceControls`. */
	preferenceControls: Record<PreferenceControl, string>;
}

/**
 * Translated labels for every consent action and preference control.
 *
 * @remarks
 * Pairs with the `banner` and `dialog` state from `useHeadlessConsentUI`, so
 * a custom UI can label any resolved action without its own map. Keys the
 * active language leaves out use English.
 *
 * @example
 * ```tsx
 * const { banner, performBannerAction } = useHeadlessConsentUI();
 * const labels = useConsentLabels();
 *
 * banner.orderedActions.map((action) => (
 *   <button key={action} onClick={() => performBannerAction(action)}>
 *     {labels.actions[action]}
 *   </button>
 * ));
 * ```
 * @public
 */
export const useConsentLabels = function useConsentLabels(): ConsentLabels {
	const translations = useTranslations();
	const sessionLabels = useSessionSurface()?.labels;
	return useMemo(
		() => ({
			actions: { ...resolveActionLabels(translations), ...sessionLabels },
			preferenceControls: resolvePreferenceControlLabels(translations),
		}),
		[translations, sessionLabels]
	);
};
