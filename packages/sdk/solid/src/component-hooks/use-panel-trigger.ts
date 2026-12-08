import type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';
import { activateOptOutLink, isOptOutTrigger } from '@inth/sdk/surface-actions';
import { resolveOptOutLink } from '@inth/sdk/surface-state';
import { isTriggerVisible } from '@inth/sdk/ui/utils/trigger-utils';
import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useKernel } from '../context';
import {
	useActiveUI,
	useHasConsentPreferences,
	usePromptRequirement,
	useResolvedPresentation,
	useSessionSurface,
	useSetActiveUI,
	useSnapshot,
} from '../hooks';
import { useOptOutConfirmationOpen } from '../hooks/use-opt-out-confirmation';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';
import { useTranslations } from './use-translations';

export type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';

/** Options for {@link useConsentBannerTrigger}. */
export interface UseConsentBannerTriggerOptions {
	/**
	 * When the trigger shows, or an accessor of it. `always` (default) shows
	 * it whenever the preference center is closed; `after-consent` waits
	 * until no prompt is owed; `never` hides it.
	 */
	showWhen?: MaybeAccessor<ConsentBannerTriggerVisibility | undefined>;
	/** Called before the trigger opens the dialog. */
	onClick?: () => void;
}

/** What {@link useConsentBannerTrigger} returns. */
export interface UseConsentBannerTriggerResult {
	/** Whether the trigger stands for the opt-out link. */
	isOptOut: Accessor<boolean>;
	/** Whether the trigger shows now. */
	isVisible: Accessor<boolean>;
	/** Opens the preference dialog, or runs the opt-out link's action. */
	openDialog: () => void;
}

/**
 * When a control that reopens preferences shows, and what a press on it
 * does, for a custom trigger. The stock `ConsentBannerTrigger` uses it.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const trigger = useConsentBannerTrigger({ showWhen: 'after-consent' });
 * <Show when={trigger.isVisible()}>
 *   <button onClick={trigger.openDialog}>Privacy</button>
 * </Show>;
 * ```
 */
export const useConsentBannerTrigger = function useConsentBannerTrigger(
	options: UseConsentBannerTriggerOptions = {}
): UseConsentBannerTriggerResult {
	const kernel = useKernel();
	const setActiveUI = useSetActiveUI();
	const activeUI = useActiveUI();
	const confirmationOpen = useOptOutConfirmationOpen();
	const snapshot = useSnapshot();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const promptRequirement = usePromptRequirement();
	const hasConsentUI = useHasConsentPreferences();
	// Under a session its restrictions are the opt-out record, so the
	// trigger opens the Privacy Choices dialog, which reads them.
	const surface = useSessionSurface();
	const isOptOut = createMemo(
		() => surface() === null && isOptOutTrigger(snapshot())
	);
	const optOutVariant = createMemo(() =>
		isOptOut()
			? resolveOptOutLink(translations(), presentation()?.optOutLink).variant
			: null
	);
	const isVisible = createMemo(() => {
		const session = surface();
		const owed = promptRequirement().kind !== 'none';
		return isTriggerVisible({
			dialogOpen: activeUI() === 'dialog' || confirmationOpen(),
			hasConsentPreferences: session
				? session.settings !== null
				: hasConsentUI(),
			promptOwed: session
				? session.banner !== null &&
					(owed || session.banner.view.envelope.firstLayer === 'notice')
				: owed,
			showWhen: read(options.showWhen) ?? 'always',
		});
	});
	return {
		isOptOut,
		isVisible,
		openDialog: () => {
			options.onClick?.();
			const variant = optOutVariant();
			if (variant) {
				void activateOptOutLink(kernel, variant);
			} else {
				setActiveUI('dialog');
			}
		},
	};
};
