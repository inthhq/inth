/**
 * Prompt surface slot for apps that bring their own UI.
 */

import { useEffect } from 'react';
import type { ReactNode } from 'react';

import type { ConsentActions } from '../hooks/use-consent-actions';
import { useConsentActions } from '../hooks/use-consent-actions';
import {
	useActiveConsentSession,
	useEnvelope,
} from '../hooks/use-consent-session';
import { useConsentStatus } from '../hooks/use-consent-status';
import { isStatusPromptOwed } from '../lib/consent-selectors.model';
import { claimPrompt } from '../native/watch-without-native-ui';
import type { Envelope } from '../protocol';
import type {
	KernelActiveUI,
	PromptRequirement,
} from '../protocol/consent-vocabulary.model';
import { useConsentClient } from '../provider/consent-client-context';

/**
 * What the prompt slot hands its children.
 */
export interface ConsentPromptState {
	/** Surface the policy resolved to: `banner`, `dialog`, or `null`. */
	readonly activeUI: KernelActiveUI;
	/** Interaction still owed, so a shell can pick its own layout. */
	readonly promptRequirement: PromptRequirement;
	/** Actions wired to the native core. */
	readonly actions: ConsentActions;
	/**
	 * Under contract 2, what the first layer must offer: render its
	 * `layer: 'first'` controls with `useControl`. `null` under contract 1.
	 */
	readonly envelope: Envelope | null;
}

/**
 * Props for {@link ConsentPrompt}.
 */
export interface ConsentPromptProps {
	/**
	 * Rendered while an interaction is owed.
	 *
	 * @param state - The surface to render, the outstanding requirement, and
	 *   the actions.
	 * @returns Anything.
	 */
	readonly children: (state: ConsentPromptState) => ReactNode;
	/** Rendered when nothing is owed. Defaults to nothing. */
	readonly fallback?: ReactNode;
}

/**
 * Render the app's own prompt only while the policy requires one.
 *
 * The built-in surfaces live in `@inth/react-native/components`; this is the
 * slot for an app that designs its own banner and dialog. It reads the four
 * lifecycle fields, so a snapshot event that changes neither the surface nor
 * the requirement leaves it alone. Your banner and dialog record the answer
 * with `useSaveConsents()`, or under contract 2 with `useControl`. There the
 * slot follows the session's first layer.
 *
 * @example
 * ```tsx
 * <ConsentPrompt>
 *     {({ activeUI, promptRequirement }) =>
 *         activeUI === 'banner' ? (
 *             <MyBanner requirement={promptRequirement} />
 *         ) : (
 *             <MyDialog />
 *         )
 *     }
 * </ConsentPrompt>
 * ```
 *
 * @param props - Prompt props.
 * @param props.children - Rendered while a prompt is owed.
 * @param props.fallback - Rendered when nothing is owed.
 * @returns The prompt children while one is owed, or the fallback.
 */
export const ConsentPrompt = ({
	children,
	fallback = null,
}: ConsentPromptProps): ReactNode => {
	const status = useConsentStatus();
	const actions = useConsentActions();
	const client = useConsentClient();
	const session = useActiveConsentSession();
	const envelope = useEnvelope();
	// The owed prompt has somewhere to go, so a build without the stock screens
	// has no reason to warn.
	useEffect(() => claimPrompt(client), [client]);

	if (session !== null) {
		const kind = envelope?.firstLayer ?? 'none';
		if (envelope === null || kind === 'none') {
			return fallback;
		}
		return children({
			actions,
			activeUI: 'banner',
			envelope,
			promptRequirement: { kind, reason: 'missing' },
		});
	}

	if (!isStatusPromptOwed(status)) {
		return fallback;
	}

	return children({
		actions,
		activeUI: status.activeUI,
		envelope: null,
		promptRequirement: status.promptRequirement,
	});
};
