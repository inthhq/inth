import { accountReceiptShown } from '@inth/conformance/play/opt-out-confirmation';
import type { Meta, StoryObj } from '@storybook/html-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { renderAstroStory } from './render-astro-story';

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ASTRO/Core/Opt Out Confirmation',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const expectRequestHonored = async () => {
	const status = await within(document.body).findByTestId(
		'opt-out-confirmation-status',
		undefined,
		{ timeout: 5000 }
	);
	await waitFor(() =>
		expect(status).toHaveTextContent('Opt-out request honored')
	);
};

export const RequestHonored: Story = {
	play: expectRequestHonored,
	render: () => renderAstroStory('opt-out-confirmation--request-honored'),
};

export const RequestConfirmed: Story = {
	play: expectRequestHonored,
	render: () => renderAstroStory('opt-out-confirmation--request-confirmed'),
};

export const AccountCovered: Story = {
	play: expectRequestHonored,
	render: () => renderAstroStory('opt-out-confirmation--account-covered'),
};

const signalHonored: Story['play'] = async () => {
	const body = within(document.body);
	// The footer link exercises the right; the page's own link opens settings.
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
	play: signalHonored,
	render: () => renderAstroStory('opt-out-confirmation--signal-honored'),
};

export const AccountAdopted: Story = {
	play: accountReceiptShown,
	render: () => renderAstroStory('opt-out-confirmation--account-adopted'),
};
