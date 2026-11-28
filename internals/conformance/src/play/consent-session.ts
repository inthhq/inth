import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { PlayFunction } from 'storybook/internal/types';

/**
 * Plays for the contract-2 session stories (`Core/Consent Session
 * (contract 2)`): they open the states the parity runner compares across
 * frameworks once the play finishes.
 */

/** The banner's choices in place: the panel, its category group and Save. */
const expectChoicesOpen = async function expectChoicesOpen(): Promise<void> {
	const body = within(document.body);
	const panel = await body.findByTestId('consent-banner-expand-panel');
	await waitFor(() => expect(panel).toHaveAttribute('data-open', 'true'));
	const group = await body.findByTestId('consent-banner-category-group');
	const save = await body.findByTestId('consent-banner-save-button');
	await waitFor(() => {
		expect(group).toBeVisible();
		expect(save).toBeVisible();
	});
};

/**
 * Customize opens the session's settings inside the banner (§4.2): the
 * envelope's rows as the Privacy Choices category group, the settings
 * footer with Save, and no dialog. The first layer it opens from draws no
 * Close: the envelope offers one, but the stock banner ends with a choice.
 */
export const sessionCustomizeOpen: PlayFunction = async () => {
	const body = within(document.body);
	const customize = await body.findByTestId('consent-banner-customize-button');
	await waitFor(() => expect(customize).toBeVisible());
	expect(
		document.querySelector(
			'[data-testid="consent-banner-root"] [data-inth-control="close"]'
		)
	).toBeNull();
	await userEvent.click(customize);
	// The settings footer replaces the first layer's, Customize with it.
	await expectChoicesOpen();
	expect(body.queryByTestId('consent-dialog-root')).not.toBeInTheDocument();
};

/**
 * The Privacy Choices dialog under a session: the first layer's choice
 * closes the banner, then the page's trigger opens the dialog with the
 * envelope's rights and rows as its category group and the settings footer.
 */
export const sessionDialogOpen: PlayFunction = async () => {
	const body = within(document.body);
	const reject = await body.findByTestId('consent-banner-reject-button');
	await waitFor(() => expect(reject).toBeVisible());
	await userEvent.click(reject);
	await waitFor(() =>
		expect(body.queryByTestId('consent-banner-root')).not.toBeInTheDocument()
	);
	const trigger = await body.findByTestId('consent-dialog-trigger');
	await userEvent.click(
		trigger.tagName === 'BUTTON'
			? trigger
			: (trigger.querySelector<HTMLElement>('button') ?? trigger)
	);
	const card = await body.findByTestId('consent-dialog-card');
	const group = await body.findByTestId('consent-dialog-category-group');
	await waitFor(() => {
		expect(card).toBeVisible();
		expect(group).toBeVisible();
		expect(card.contains(document.activeElement)).toBe(true);
	});
};
