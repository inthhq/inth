'use client';

import type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';
import { activateOptOutLink, isOptOutTrigger } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import { isTriggerVisible } from '@inth/sdk/ui/utils/trigger-utils';
import { useCallback } from 'react';

import { useSessionSurface } from '~/context/session-surface-context';

import {
	useActiveUI,
	useHasConsentPreferences,
	usePromptRequirement,
	useResolvedPresentation,
	useSetActiveUI,
	useSnapshot,
} from '../hooks';
import { useOptOutConfirmationOpen } from '../hooks/use-opt-out';
import { useKernel } from '../use-kernel';
import { useTranslations } from './use-translations';

/**
 * When a trigger surface is visible.
 *
 * - `always` renders whenever the preference center is closed.
 * - `after-consent` renders only once no prompt is owed: after a choice is
 *   saved or a notice is dismissed, and again once a policy change that
 *   asks for a new prompt is answered.
 * - `never` hides the surface so the host can open the dialog itself.
 */
export type { ConsentBannerTriggerVisibility };
export interface UseConsentBannerTriggerOptions {
	showWhen?: ConsentBannerTriggerVisibility;
	onClick?: () => void;
}
export interface UseConsentBannerTriggerResult {
	isOptOut: boolean;
	isVisible: boolean;
	openDialog: () => void;
}

/** Persistent preferences access does not depend on a choice or prompt. */
export const useConsentBannerTrigger = function useConsentBannerTrigger(
	options: UseConsentBannerTriggerOptions = {}
): UseConsentBannerTriggerResult {
	const { showWhen = 'always', onClick } = options;
	const kernel = useKernel();
	const setActiveUI = useSetActiveUI();
	const activeUI = useActiveUI();
	const confirmationOpen = useOptOutConfirmationOpen();
	const snapshot = useSnapshot();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const promptRequirement = usePromptRequirement();
	const hasConsentUI = useHasConsentPreferences();
	// A contract-2 kernel resolves no contract-1 rule: its session decides.
	const session = useSessionSurface();
	// Under contract 2 the session's restrictions are the opt-out record, so
	// the trigger opens the Privacy Choices dialog, which reads them.
	const isOptOut = session === null && isOptOutTrigger(snapshot);
	const optOutVariant = isOptOut
		? resolveOptOutLink(translations, presentation?.optOutLink).variant
		: null;
	const openDialog = useCallback(() => {
		onClick?.();
		if (optOutVariant) {
			void activateOptOutLink(kernel, optOutVariant);
		} else {
			setActiveUI('dialog');
		}
	}, [kernel, onClick, optOutVariant, setActiveUI]);
	return {
		isOptOut,
		isVisible: isTriggerVisible({
			dialogOpen: activeUI === 'dialog' || confirmationOpen,
			hasConsentPreferences: session ? session.settings !== null : hasConsentUI,
			promptOwed: session
				? session.banner !== null &&
					(promptRequirement.kind !== 'none' ||
						session.banner.view.envelope.firstLayer === 'notice')
				: promptRequirement.kind !== 'none',
			showWhen,
		}),
		openDialog,
	};
};
