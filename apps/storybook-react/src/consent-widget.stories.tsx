import {
	expandedCategories,
	expandedVendors,
} from '@inth/conformance/play/consent-widget';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';

import { ConsentWidget } from '../../../packages/sdk/react/src/index';
import { storybookVendorStoredConsent } from '../../storybook-consent-policy';
import {
	editableConsentOptions,
	editableStoredConsent,
	StorybookConsentProvider,
} from './storybook-consent-fixtures';

const meta = {
	component: ConsentWidget,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - REACT/Core/Consent Widget',
} satisfies Meta<typeof ConsentWidget>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => (
		<StorybookConsentProvider
			options={editableConsentOptions}
			sessionOptions={{ place: 'DE' }}
			storedConsent={editableStoredConsent}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

export const ExpandedCategories: Story = {
	...Default,
	play: expandedCategories,
};

/** Policy-declared services nested under their categories. */
export const WithVendors: Story = {
	render: () => (
		<StorybookConsentProvider
			options={editableConsentOptions}
			sessionOptions={{ place: 'DE', withServices: true }}
			storedConsent={storybookVendorStoredConsent}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Marketing expanded, one service turned off in the draft. */
export const WithVendorsExpanded: Story = {
	...WithVendors,
	play: expandedVendors,
};

/** Under an opt-out policy before the visitor opts out. */
export const OptOutNotOptedOut: Story = {
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			}}
			sessionOptions={{ optOut: 'none', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Durable opt-out honored by a visitor request before backend rights confirmation. */
export const OptOutHonoredByRequest: Story = {
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			}}
			sessionOptions={{ optOut: 'request', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Durable opt-out with sale and sharing confirmed by the backend. */
export const OptOutConfirmedSaleAndShare: Story = {
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			}}
			sessionOptions={{ optOut: 'confirmed', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Durable opt-out honored by a visitor request with the two-step lift control. */
export const OptOutWithOptInLink: Story = {
	play: async ({ canvasElement }) => {
		await waitFor(() => {
			const lift = canvasElement.querySelector(
				'[data-testid^="consent-control-lift-"]'
			);
			expect(lift).not.toBeNull();
			expect(lift).toBeVisible();
		});
	},
	render: () => (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			}}
			sessionOptions={{ optOut: 'request', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Durable opt-out honored by an active GPC signal. */
export const OptOutGpcLocked: Story = {
	play: async ({ canvasElement }) => {
		await waitFor(() => {
			const status = canvasElement.querySelector(
				'[data-testid^="consent-control-status-"]'
			);
			expect(status).not.toBeNull();
			expect(status?.textContent?.trim()).not.toBe('');
		});
	},
	render: () => (
		<StorybookConsentProvider
			options={editableConsentOptions}
			sessionOptions={{ gpc: true, optOut: 'gpc', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};

/** Account-held opt-out; switches stay usable with the account notice below each row. */
export const OptOutHeldByAccount: Story = {
	render: () => (
		<StorybookConsentProvider
			options={editableConsentOptions}
			sessionOptions={{ optOut: 'account', place: 'US-CA' }}
		>
			<div style={{ width: '32rem' }}>
				<ConsentWidget />
			</div>
		</StorybookConsentProvider>
	),
};
