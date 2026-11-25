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
 * active language leaves out use English. Under a contract-2 session every
 * label is the policy pack's, and an action the envelope does not offer
 * reads `''`.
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
	const session = useSessionSurface();
	const sessionLabels = session?.labels;
	const slots = session?.slots;
	return useMemo(() => {
		if (!(sessionLabels && slots)) {
			return {
				actions: resolveActionLabels(translations),
				preferenceControls: resolvePreferenceControlLabels(translations),
			};
		}
		// Contract 2: the pack's words only; an action the envelope does not
		// offer has none.
		return {
			actions: {
				accept: sessionLabels.accept ?? '',
				customize: sessionLabels.customize ?? '',
				dismiss: sessionLabels.dismiss ?? '',
				reject: sessionLabels.reject ?? '',
				save: sessionLabels.save ?? '',
			},
			preferenceControls: {
				'opt-out': slots['link.privacy-choices'],
				preferences: slots['settingsLink.label'],
			},
		};
	}, [translations, sessionLabels, slots]);
};
