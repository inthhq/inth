import {
	resolveActionLabels,
	resolvePreferenceControlLabels,
} from '@inth/sdk/engine';
import type { PreferenceControl, PresentationAction } from '@inth/sdk/engine';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useSessionSurface } from '../hooks';
import { useTranslations } from './use-translations';

/** Labels for the controls a consent surface renders. */
export interface ConsentLabels {
	/** Button label for each action in `actionGroups`. */
	actions: Record<PresentationAction, string>;
	/** Label for each entry in `preferenceControls`. */
	preferenceControls: Record<PreferenceControl, string>;
}

/**
 * Translated labels for every consent action and preference control, so a
 * custom UI can label any resolved action without its own map. Keys the
 * active language leaves out use English. Under a session every label is
 * the policy's, and an action the envelope does not offer reads `''`.
 *
 * @returns An accessor of the labels.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const labels = useConsentLabels();
 * <button onClick={accept}>{labels().actions.accept}</button>;
 * ```
 */
export const useConsentLabels =
	function useConsentLabels(): Accessor<ConsentLabels> {
		const translations = useTranslations();
		const surface = useSessionSurface();
		return createMemo(() => {
			const current = surface();
			if (!current) {
				return {
					actions: resolveActionLabels(translations()),
					preferenceControls: resolvePreferenceControlLabels(translations()),
				};
			}
			const { labels, slots } = current;
			return {
				actions: {
					accept: labels.accept ?? '',
					customize: labels.customize ?? '',
					dismiss: labels.dismiss ?? '',
					reject: labels.reject ?? '',
					save: labels.save ?? '',
				},
				preferenceControls: {
					'opt-out': slots['link.privacy-choices'],
					preferences: slots['settingsLink.label'],
				},
			};
		});
	};
