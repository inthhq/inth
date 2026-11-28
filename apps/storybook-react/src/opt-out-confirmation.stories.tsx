import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
	ConsentBanner,
	OptOutConfirmation,
	PrivacyChoicesLink,
} from '../../../packages/sdk/react/src/index';
import {
	storybookOptOutConfirmationRecords,
	storybookOptOutPolicy,
	storybookOptOutPolicyResolution,
} from '../../storybook-consent-policy';
import {
	editableConsentOptions,
	StorybookConsentProvider,
	storybookMode,
} from './storybook-consent-fixtures';

const expectRequestHonored = async () => {
	const status = await within(document.body).findByTestId(
		'opt-out-confirmation-status'
	);
	await waitFor(() =>
		expect(status).toHaveTextContent('Opt-out request honored')
	);
};

const meta = {
	component: OptOutConfirmation,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - REACT/Core/Opt Out Confirmation',
} satisfies Meta<typeof OptOutConfirmation>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RequestHonored: Story = {
	play: expectRequestHonored,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				mode: storybookMode([storybookOptOutPolicy]),
				overrides: { country: 'US', gpc: false, region: 'CA' },
				prefetch: {
					initialPolicyResolution: storybookOptOutPolicyResolution,
					initialRecords: storybookOptOutConfirmationRecords('request'),
				},
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
		>
			<OptOutConfirmation
				disableAnimation
				open
			/>
		</StorybookConsentProvider>
	),
};

export const RequestConfirmed: Story = {
	play: expectRequestHonored,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				mode: storybookMode([storybookOptOutPolicy]),
				overrides: { country: 'US', gpc: false, region: 'CA' },
				prefetch: {
					initialPolicyResolution: storybookOptOutPolicyResolution,
					initialRecords: storybookOptOutConfirmationRecords('confirmed'),
				},
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
		>
			<OptOutConfirmation
				disableAnimation
				open
			/>
		</StorybookConsentProvider>
	),
};

export const AccountCovered: Story = {
	play: expectRequestHonored,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				mode: storybookMode([storybookOptOutPolicy]),
				overrides: { country: 'US', gpc: false, region: 'CA' },
				prefetch: {
					initialPolicyResolution: storybookOptOutPolicyResolution,
					initialRecords: storybookOptOutConfirmationRecords('account-covered'),
				},
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
		>
			<OptOutConfirmation
				disableAnimation
				open
			/>
		</StorybookConsentProvider>
	),
};

/**
 * A Global Privacy Control signal is honored as an opt-out: the link
 * reopens the banner on the sale right, already opted out.
 */
const signalHonored: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(await body.findByTestId('privacy-choices-link'));
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
	const row = await body.findByTestId(
		'consent-banner-rights-row-us-opt-out:opt-out-sale'
	);
	await waitFor(() => expect(row).toHaveTextContent(/Request honored/u));
	expect(
		body.getByTestId(
			'consent-banner-right-option-us-opt-out:opt-out-sale-protect'
		)
	).toHaveAttribute('aria-pressed', 'true');
};

export const SignalHonored: Story = {
	play: signalHonored,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				mode: storybookMode([storybookOptOutPolicy]),
				overrides: { country: 'US', gpc: true, region: 'CA' },
				prefetch: {
					initialPolicyResolution: storybookOptOutPolicyResolution,
					initialPrivacySignals: { gpc: true },
					initialRecords: storybookOptOutConfirmationRecords('signal'),
				},
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
		>
			<PrivacyChoicesLink />
			<ConsentBanner disableAnimation />
		</StorybookConsentProvider>
	),
};
