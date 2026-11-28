import { expect, userEvent, within } from 'storybook/test';
import type { PlayFunction } from 'storybook/internal/types';

/**
 * Tabs to the consent link, presses Enter, and verifies the dialog opens.
 */
export const linkOpensDialog: PlayFunction = async ({ canvasElement }) => {
	const canvas = within(canvasElement);
	const link = await canvas.findByRole('button', {
		name: /privacy (?:preferences|settings)/iu,
	});
	await userEvent.tab();
	await expect(link).toHaveFocus();
	await userEvent.keyboard('{Enter}');
	await expect(
		await within(document.body).findByTestId('consent-dialog-root')
	).toBeInTheDocument();
};
