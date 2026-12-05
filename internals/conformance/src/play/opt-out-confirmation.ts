import type { PlayFunction } from 'storybook/internal/types';
import { expect, waitFor, within } from 'storybook/test';

/**
 * The standalone opt-out confirmation is open for an opt-out made by a
 * Global Privacy Control signal.
 */
const expectSignalReceipt =
	async function expectSignalReceipt(): Promise<void> {
		const body = within(document.body);
		const status = await body.findByTestId(
			'opt-out-confirmation-status',
			undefined,
			{ timeout: 5000 }
		);
		await waitFor(() =>
			expect(status).toHaveTextContent(
				/signal honored|Global Privacy Control/iu
			)
		);
	};
export const signalReceiptShown: PlayFunction = expectSignalReceipt;

/**
 * The standalone opt-out confirmation is open for an opt-out saved on the
 * visitor's account.
 */
const expectAccountReceipt =
	async function expectAccountReceipt(): Promise<void> {
		const body = within(document.body);
		const description = await body.findByTestId(
			'opt-out-confirmation-description',
			undefined,
			{ timeout: 5000 }
		);
		await waitFor(() => expect(description).toHaveTextContent(/account/iu));
	};
export const accountReceiptShown: PlayFunction = expectAccountReceipt;
