'use client';

import { useMemo } from 'react';

import { useSessionSurface } from '~/context/session-surface-context';
import { useFirstLayer } from '~/session/hooks';

/**
 * Title, description, and prompt kind for the banner under the active
 * policies session's first layer.
 *
 * @returns The copy the banner renders from the policy's wording.
 * @public
 */
export const useBannerCopy = function useBannerCopy(): {
	title: string;
	description: string;
	prompt: 'choice' | 'notice' | 'none';
} {
	const session = useSessionSurface();
	const firstLayer = useFirstLayer();
	const prompt =
		(session?.banner?.view.envelope ?? session?.envelope)?.firstLayer ??
		firstLayer;
	const title = session?.banner?.title?.text ?? session?.title ?? '';
	const description = session?.banner?.body?.text ?? session?.description ?? '';
	return useMemo(
		() => ({ description, prompt, title }),
		[description, prompt, title]
	);
};
