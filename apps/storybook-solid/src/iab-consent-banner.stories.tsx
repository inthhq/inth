/**
 * The stock IAB banner under an IAB TCF policy, paired with React's
 * `IAB/IAB Consent Banner` stories on the same vendor list, CMP and place.
 */
import { customizeFlow } from '@inth/conformance/play/iab-consent-banner';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import { IABConsentBanner } from '../../../packages/sdk/solid/src/iab';
import { storybookIABPresentation } from '../../storybook-consent-policy';
import { StorybookConsentProvider } from './storybook-consent-fixtures';

/** The banner under the IAB policy in Germany, with the vendor list inline. */
const IABStory = () => (
	<StorybookConsentProvider
		options={{
			iab: { cmpId: 160, gvl: mockGVL },
			presentation: storybookIABPresentation,
		}}
		sessionOptions={{ iab: true, territory: 'DE' }}
	>
		<IABConsentBanner />
	</StorybookConsentProvider>
);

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

const meta = {
	component: IABConsentBanner,
	parameters: {
		layout: 'fullscreen',
	},
	render: () => <IABStory />,
	title: 'COMPONENTS - SOLID/IAB/IAB Consent Banner',
} satisfies Meta<typeof IABConsentBanner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const CustomizeFlow: Story = {
	play: customizeFlow,
};

export const VendorsTab: Story = {
	play: vendorsTab,
};
