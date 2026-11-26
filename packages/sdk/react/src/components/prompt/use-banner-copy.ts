'use client';

import { resolvePromptCopy } from '@inth/sdk/engine';
import { useMemo } from 'react';

import { useTranslations } from '~/component-hooks/use-translations';
import { useSessionSurface } from '~/context/session-surface-context';
import { usePolicyRule } from '~/hooks';

/**
 * Title and description for the banner under the active policy prompt.
 *
 * @remarks
 * A notice prompt reads the `noticeTitle` and `noticeDescription` copy so
 * it informs rather than asks. Languages that have not translated the notice
 * copy fall back to their own choice copy, then to English. Under a
 * contract-2 session both are the policy pack's first layer.
 *
 * @returns The copy the banner should render when no props override it.
 *
 * @example
 * ```tsx
 * const { title, description } = useBannerCopy();
 * ```
 * @public
 */
export const useBannerCopy = function useBannerCopy(): {
	title: string;
	description: string;
	prompt: 'choice' | 'notice' | 'none';
} {
	const translations = useTranslations();
	const { prompt: policyPrompt } = usePolicyRule();
	const session = useSessionSurface();
	const prompt =
		(session?.banner?.view.envelope ?? session?.envelope)?.firstLayer ??
		policyPrompt;
	// Contract 2: the pack's first layer, never the SDK's copy (§5).
	const contract2 = session !== null;
	const title = session?.banner?.title?.text ?? session?.title ?? '';
	const description = session?.banner?.body?.text ?? session?.description ?? '';
	return useMemo(() => {
		if (contract2) {
			return { description, prompt, title };
		}
		const copy = resolvePromptCopy(translations, prompt);
		return { description: copy.description, prompt, title: copy.title };
	}, [contract2, translations, prompt, title, description]);
};
