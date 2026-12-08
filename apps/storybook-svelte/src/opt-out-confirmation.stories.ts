import { accountReceiptShown } from '@inth/conformance/play/opt-out-confirmation';
import type { Meta, StoryObj } from '@storybook/svelte-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import OptOutConfirmationStory from './opt-out-confirmation-story.svelte';

const meta = {
	component: OptOutConfirmationStory,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - SVELTE/Core/Opt Out Confirmation',
} satisfies Meta<typeof OptOutConfirmationStory>;

export default meta;

type Story = StoryObj<typeof meta>;

const expectRequestHonored = async () => {
	const status = await within(document.body).findByTestId(
		'opt-out-confirmation-status'
	);
	await waitFor(() =>
		expect(status).toHaveTextContent('Opt-out request honored')
	);
};

export const RequestHonored: Story = {
	args: {
		optOutLink: 'do-not-sell',
		variant: 'request',
	},
	play: expectRequestHonored,
};

export const RequestConfirmed: Story = {
	args: {
		optOutLink: 'do-not-sell',
		variant: 'confirmed',
	},
	play: expectRequestHonored,
};

export const AccountCovered: Story = {
	args: {
		optOutLink: 'do-not-sell',
		variant: 'account-covered',
	},
	play: expectRequestHonored,
};

/**
 * Settings reopen the banner on the sale right, already opted out. The
 * footer link exercises the right instead, so the page's own link opens
 * them.
 */
const signalHonored: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(await body.findByTestId('consent-dialog-trigger'));
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
	const row = await body.findByTestId(
		'consent-banner-rights-row-us-ca:sale-share'
	);
	// A right the browser's GPC signal holds names the signal, not a request.
	await waitFor(() =>
		expect(row).toHaveTextContent(/Global Privacy Control signal is on/u)
	);
	expect(
		body.getByTestId('consent-banner-right-option-us-ca:sale-share-protect')
	).toHaveAttribute('aria-pressed', 'true');
};

export const SignalHonored: Story = {
	args: {
		optOutLink: 'do-not-sell',
		variant: 'signal',
	},
	play: signalHonored,
};

export const AccountAdopted: Story = {
	args: {
		optOutLink: 'do-not-sell',
		variant: 'account-adopted',
	},
	play: accountReceiptShown,
};
