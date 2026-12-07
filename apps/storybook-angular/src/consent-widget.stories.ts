import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentWidget } from '@inth/angular/consent-widget';
import {
	expandedCategories,
	expandedVendors,
} from '@inth/conformance/play/consent-widget';
import { expect, waitFor } from 'storybook/test';

import { storybookVendorStoredConsent } from '../../storybook-consent-policy';
import {
	consentApplication,
	editableConsentOptions,
	editableStoredConsent,
} from './storybook-consent-fixtures';

const template = `
	<div style="width: 32rem;">
		<inth-consent-widget />
	</div>
`;

const meta = {
	parameters: {
		layout: 'centered',
	},
	render: () => ({
		applicationConfig: consentApplication({
			options: editableConsentOptions,
			storedConsent: editableStoredConsent,
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
	title: 'COMPONENTS - ANGULAR/Core/Consent Widget',
} satisfies Meta;

export default meta;

type Story = StoryObj;

export const Default: Story = {};

export const ExpandedCategories: Story = {
	play: expandedCategories,
};

/** Policy-declared services nested under their categories. */
export const WithVendors: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			options: editableConsentOptions,
			sessionOptions: { place: 'DE', withServices: true },
			storedConsent: storybookVendorStoredConsent,
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

/** Marketing expanded, one service turned off in the draft. */
export const WithVendorsExpanded: Story = {
	...WithVendors,
	play: expandedVendors,
};

export const OptOutNotOptedOut: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

export const OptOutHonoredByRequest: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'request',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

export const OptOutConfirmedSaleAndShare: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'confirmed',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

export const OptOutWithOptInLink: Story = {
	play: async ({ canvasElement }) => {
		await waitFor(() => {
			const lift = canvasElement.querySelector(
				'[data-testid^="consent-control-opt-back-in-"]'
			);
			expect(lift).not.toBeNull();
			expect(lift).toBeVisible();
		});
	},
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'request',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

export const OptOutGpcLocked: Story = {
	play: async ({ canvasElement }) => {
		await waitFor(() => {
			const status = canvasElement.querySelector(
				'[data-testid^="consent-control-status-"], [data-testid="consent-control-signal-status"]'
			);
			expect(status).not.toBeNull();
			expect(status?.textContent?.trim()).not.toBe('');
		});
	},
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'gpc',
			options: editableConsentOptions,
			sessionOptions: { gpc: true, place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};

export const OptOutHeldByAccount: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'account',
			options: editableConsentOptions,
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: { imports: [ConsentWidget] },
		template,
	}),
};
