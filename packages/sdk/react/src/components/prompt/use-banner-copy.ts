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
 * copy fall back to their own choice copy, then to English.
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
	const title = session?.banner?.title?.text;
	const description = session?.banner?.body?.text;
	return useMemo(() => {
		const copy = resolvePromptCopy(translations, prompt);
		return {
			description: description ?? copy.description,
			prompt,
			title: title ?? copy.title,
		};
	}, [translations, prompt, title, description]);
};
