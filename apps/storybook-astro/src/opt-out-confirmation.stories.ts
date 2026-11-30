import {
	accountReceiptShown,
	signalReceiptShown,
} from '@inth/conformance/play/opt-out-confirmation';
import type { Meta, StoryObj } from '@storybook/html-vite';
import { expect, waitFor, within } from 'storybook/test';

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

export const SignalHonored: Story = {
	play: signalReceiptShown,
	render: () => renderAstroStory('opt-out-confirmation--signal-honored'),
};

export const AccountAdopted: Story = {
	play: accountReceiptShown,
	render: () => renderAstroStory('opt-out-confirmation--account-adopted'),
};
