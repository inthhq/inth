import { accountReceiptShown } from '@inth/conformance/play/opt-out-confirmation';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import OptOutConfirmation from '../../../packages/sdk/vue/src/runtime/components/opt-out-confirmation.vue';
import PrivacyChoicesLink from '../../../packages/sdk/vue/src/runtime/components/privacy-choices-link.vue';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt/prompt.vue';
import { SettingsLink } from './consent-ui-stories';
import { useStorybookOptOutConsent as setupStorybookOptOutConsent } from './storybook-consent-fixtures';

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
	title: 'COMPONENTS - VUE/Core/Opt Out Confirmation',
} satisfies Meta<typeof OptOutConfirmation>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RequestHonored: Story = {
	play: expectRequestHonored,
	render: () => ({
		components: { OptOutConfirmation },
		setup() {
			setupStorybookOptOutConsent('request', {
				configOverrides: {
					disableAnimation: true,
					presentation: { optOutLink: 'do-not-sell' },
					reloadOnConsentRevoked: false,
				},
			});
		},
		template: '<OptOutConfirmation disable-animation open />',
	}),
};

export const RequestConfirmed: Story = {
	play: expectRequestHonored,
	render: () => ({
		components: { OptOutConfirmation },
		setup() {
			setupStorybookOptOutConsent('confirmed', {
				configOverrides: {
					disableAnimation: true,
					presentation: { optOutLink: 'do-not-sell' },
					reloadOnConsentRevoked: false,
				},
			});
		},
		template: '<OptOutConfirmation disable-animation open />',
	}),
};

export const AccountCovered: Story = {
	play: expectRequestHonored,
	render: () => ({
		components: { OptOutConfirmation },
		setup() {
			setupStorybookOptOutConsent('account-covered', {
				configOverrides: {
					disableAnimation: true,
					presentation: { optOutLink: 'do-not-sell' },
					reloadOnConsentRevoked: false,
				},
			});
		},
		template: '<OptOutConfirmation disable-animation open />',
	}),
};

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
	render: () => ({
		components: { ConsentBanner, PrivacyChoicesLink, SettingsLink },
		setup() {
			setupStorybookOptOutConsent('signal', {
				configOverrides: {
					disableAnimation: true,
					presentation: { optOutLink: 'do-not-sell' },
					reloadOnConsentRevoked: false,
				},
			});
		},
		// The footer link exercises the right; the page's own link opens settings.
		template:
			'<SettingsLink label="Privacy settings" /><PrivacyChoicesLink /><ConsentBanner disable-animation />',
	}),
};

export const AccountAdopted: Story = {
	play: accountReceiptShown,
	render: () => ({
		components: { ConsentBanner, OptOutConfirmation },
		setup() {
			setupStorybookOptOutConsent('account-adopted', {
				configOverrides: {
					disableAnimation: true,
					presentation: { optOutLink: 'do-not-sell' },
					reloadOnConsentRevoked: false,
				},
			});
		},
		template:
			'<OptOutConfirmation disable-animation open /><ConsentBanner disable-animation />',
	}),
};
