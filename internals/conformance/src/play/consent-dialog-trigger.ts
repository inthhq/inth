import type { PlayFunction } from 'storybook/internal/types';
import { expect, userEvent, within } from 'storybook/test';

/**
 * Clicks the floating trigger button and verifies the consent dialog opens.
 */
export const triggerOpensDialog: PlayFunction = async () => {
	const body = within(document.body);
	await userEvent.click(await body.findByTestId('consent-dialog-trigger'));
	await expect(
		await body.findByTestId('consent-dialog-root')
	).toBeInTheDocument();
};
