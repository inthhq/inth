import { createMemo } from 'solid-js';
import type { Accessor } from 'solid-js';

import { usePromptKind, useSessionSurface } from '../../hooks';

/** What {@link useBannerCopy} returns. */
export interface BannerCopy {
	title: string;
	description: string;
	prompt: 'choice' | 'notice' | 'none';
}

/**
 * Title, description, and prompt kind for the banner under the active
 * policies session's first layer.
 *
 * @returns An accessor of the copy the banner renders from the policy's
 * wording.
 * @public
 */
export const useBannerCopy = function useBannerCopy(): Accessor<BannerCopy> {
	const surface = useSessionSurface();
	const promptKind = usePromptKind();
	return createMemo(() => {
		const session = surface();
		return {
			description: session?.banner?.body?.text ?? session?.description ?? '',
			prompt:
				(session?.banner?.view.envelope ?? session?.envelope)?.firstLayer ??
				promptKind(),
			title: session?.banner?.title?.text ?? session?.title ?? '',
		};
	});
};
