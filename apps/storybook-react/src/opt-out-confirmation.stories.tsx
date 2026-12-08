import { accountReceiptShown } from '@inth/conformance/play/opt-out-confirmation';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { useSetActiveUI } from '../../../packages/sdk/react/src/hooks';
import {
	ConsentBanner,
	OptOutConfirmation,
	PrivacyChoicesLink,
} from '../../../packages/sdk/react/src/index';
import {
	editableConsentOptions,
	StorybookConsentProvider,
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
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
			sessionOptions={{ optOut: 'request', place: 'US-CA' }}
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
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
			sessionOptions={{ optOut: 'confirmed', place: 'US-CA' }}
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
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
			sessionOptions={{ optOut: 'account-covered', place: 'US-CA' }}
		>
			<OptOutConfirmation
				disableAnimation
				open
			/>
		</StorybookConsentProvider>
	),
};

/**
 * The site's own link to settings. The footer link exercises the opt-out
 * right it is named after instead.
 */
const SettingsLink = () => {
	const setActiveUI = useSetActiveUI();
	return (
		<button
			type="button"
			data-testid="consent-dialog-trigger"
			style={{
				background: 'none',
				border: 0,
				color: 'inherit',
				cursor: 'pointer',
				font: 'inherit',
				padding: 0,
				textDecoration: 'underline',
			}}
			onClick={() => setActiveUI('dialog')}
		>
			Privacy settings
		</button>
	);
};

/**
 * A Global Privacy Control signal is honored as an opt-out: settings
 * reopen the banner on the sale right, already opted out.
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
	play: signalHonored,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
			sessionOptions={{ gpc: true, optOut: 'signal', place: 'US-CA' }}
		>
			<SettingsLink />
			<PrivacyChoicesLink />
			<ConsentBanner disableAnimation />
		</StorybookConsentProvider>
	),
};

/**
 * An opt-out saved on the visitor's account reaches this browser when they
 * sign in. Its confirmation names the account. The notice at collection
 * was never shown on this browser, so the first layer stays up beside it.
 */
export const AccountAdopted: Story = {
	play: accountReceiptShown,
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			}}
			sessionOptions={{ optOut: 'account-adopted', place: 'US-CA' }}
		>
			<OptOutConfirmation
				disableAnimation
				open
			/>
			<ConsentBanner disableAnimation />
		</StorybookConsentProvider>
	),
};
