import type { PlayFunction } from 'storybook/internal/types';
import { expect, userEvent, within } from 'storybook/test';

/**
 * Clicks the IAB banner customize button and verifies the folding preference
 * panel expands in place.
 */
export const customizeFlow: PlayFunction = async () => {
	const body = within(document.body);
	await userEvent.click(
		await body.findByTestId('iab-consent-banner-customize-button')
	);
	await expect(
		await body.findByTestId('iab-consent-banner-expand-panel')
	).toBeInTheDocument();
};
