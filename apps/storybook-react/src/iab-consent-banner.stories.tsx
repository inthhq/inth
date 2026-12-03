import { customizeFlow } from '@inth/conformance/play/iab-consent-banner';
import type { Meta, StoryObj } from '@storybook/react-vite';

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
