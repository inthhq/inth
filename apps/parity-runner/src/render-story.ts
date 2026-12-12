import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

import { STORY_LOAD_TIMEOUT_MS } from './pair-stories';

/** Load the same completed story for DOM, geometry and pixel comparisons. */
export const renderStory = async function renderStory(
	page: Page,
	baseUrl: string,
	storyId: string
): Promise<void> {
	const url = new URL(`/iframe.html?id=${storyId}&viewMode=story`, baseUrl);
	// A story that never settles fails here, by name, not as the
	// whole test's timeout.
	await page.goto(url.toString(), {
		timeout: STORY_LOAD_TIMEOUT_MS,
		waitUntil: 'networkidle',
	});
	// The iframe can reach network idle while Storybook is still preparing
	// the story. A banner can also portal out of the root, so wait for the
	// requested story and its play function to finish, not a visible root.
	await page.waitForFunction((id) => {
		const preview = (
			window as typeof window & {
				__STORYBOOK_PREVIEW__?: {
					storyRenders: { id: string; phase: string }[];
				};
			}
		).__STORYBOOK_PREVIEW__;
		return preview?.storyRenders.some(
			(render) => render.id === id && render.phase === 'finished'
		);
	}, storyId);
	await expect(
		page.locator('body'),
		`${storyId}: story render or play failed`
	).not.toHaveClass(/sb-show-errordisplay/u);
};
