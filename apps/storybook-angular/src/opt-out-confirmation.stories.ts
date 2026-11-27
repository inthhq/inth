import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentDialogLink } from '@inth/angular';
import {
	ConsentDialog,
	OptOutConfirmation,
} from '@inth/angular/consent-dialog';
import {
	accountAdopted,
	signalHonored,
} from '@inth/conformance/play/opt-out-confirmation';
import { expect, waitFor, within } from 'storybook/test';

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

const openConfirmationTemplate = `
	<inth-opt-out-confirmation [disableAnimation]="true" [open]="true" />
`;

const linkConfirmationTemplate = `
	<button inthConsentDialogLink [right]="'opt-out'" type="button"></button>
	<inth-opt-out-confirmation [disableAnimation]="true" />
	<inth-consent-dialog [disableAnimation]="true" />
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
			imports: [ConsentDialog, ConsentDialogLink, OptOutConfirmation],
		},
		template: linkConfirmationTemplate,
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
			imports: [ConsentDialog, ConsentDialogLink, OptOutConfirmation],
		},
		template: linkConfirmationTemplate,
	}),
};
