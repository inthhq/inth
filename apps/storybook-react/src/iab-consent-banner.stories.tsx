import { customizeFlow } from '@inth/conformance/play/iab-consent-banner';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { IABConsentBanner } from '../../../packages/sdk/react/src/iab';
import { StorybookIABProvider } from './storybook-consent-fixtures';

const meta = {
	component: IABConsentBanner,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - REACT/IAB/IAB Consent Banner',
} satisfies Meta<typeof IABConsentBanner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => (
		<StorybookIABProvider>
			<IABConsentBanner />
		</StorybookIABProvider>
	),
};

export const CustomizeFlow: Story = {
	play: customizeFlow,
	render: () => (
		<StorybookIABProvider>
			<IABConsentBanner />
		</StorybookIABProvider>
	),
};

/**
 * Customize, then the Vendors tab with Index Exchange folded open, so one
 * row is compared open and the others closed.
 */
const vendorsTab: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(
		await body.findByTestId('iab-consent-banner-customize-button')
	);
	await userEvent.click(await body.findByTestId('iab-folding-tab-vendors'));
	const row = await body.findByTestId('iab-vendor-10');
	const trigger = within(row).getByRole('button', { expanded: false });
	await userEvent.click(trigger);
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	// Clicking a row near the bottom of the viewport scrolls the panel by an
	// amount that differs between frameworks. Compare it from the top.
	const scrollArea = body.getByRole('tabpanel').parentElement;
	scrollArea?.scrollTo({ top: 0 });
	await waitFor(() => expect(scrollArea).not.toHaveAttribute('data-fade-top'));
};

export const VendorsTab: Story = {
	play: vendorsTab,
	render: () => (
		<StorybookIABProvider>
			<IABConsentBanner />
		</StorybookIABProvider>
	),
};
