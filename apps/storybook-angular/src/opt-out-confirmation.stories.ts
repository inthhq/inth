import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import {
	ConsentBanner,
	ConsentDialogLink,
	OptOutConfirmation,
	PrivacyChoicesLink,
} from '@inth/angular';
import { accountAdopted } from '@inth/conformance/play/opt-out-confirmation';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

const expectRequestHonored = async () => {
	const status = await within(document.body).findByTestId(
		'opt-out-confirmation-status'
	);
	await waitFor(() =>
		expect(status).toHaveTextContent('Opt-out request honored')
	);
};

const signalHonored: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(await body.findByTestId('privacy-choices-link'));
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

const openConfirmationTemplate = `
	<inth-opt-out-confirmation [disableAnimation]="true" [open]="true" />
`;

const linkConfirmationTemplate = `
	<button inthConsentDialogLink [right]="'opt-out'" type="button"></button>
	<inth-opt-out-confirmation [disableAnimation]="true" />
	<inth-consent-banner [disableAnimation]="true" />
`;

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ANGULAR/Core/Opt Out Confirmation',
} satisfies Meta;

export default meta;

type Story = StoryObj;

export const RequestHonored: Story = {
	play: expectRequestHonored,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'request',
			options: {
				...editableConsentOptions,
				disableAnimation: true,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [OptOutConfirmation],
		},
		template: openConfirmationTemplate,
	}),
};

export const RequestConfirmed: Story = {
	play: expectRequestHonored,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'confirmed',
			options: {
				...editableConsentOptions,
				disableAnimation: true,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [OptOutConfirmation],
		},
		template: openConfirmationTemplate,
	}),
};

export const AccountCovered: Story = {
	play: expectRequestHonored,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'account-covered',
			options: {
				...editableConsentOptions,
				disableAnimation: true,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [OptOutConfirmation],
		},
		template: openConfirmationTemplate,
	}),
};

export const SignalHonored: Story = {
	play: signalHonored,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'signal',
			options: {
				...editableConsentOptions,
				disableAnimation: true,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			},
			sessionOptions: { gpc: true, place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentBanner, PrivacyChoicesLink],
		},
		template: `
			<inth-privacy-choices-link />
			<inth-consent-banner [disableAnimation]="true" />
		`,
	}),
};

export const AccountAdopted: Story = {
	play: accountAdopted,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'account-adopted',
			options: {
				...editableConsentOptions,
				disableAnimation: true,
				presentation: { optOutLink: 'do-not-sell' },
				reloadOnConsentRevoked: false,
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentBanner, ConsentDialogLink, OptOutConfirmation],
		},
		template: linkConfirmationTemplate,
	}),
};
