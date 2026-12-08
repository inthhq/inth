import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, waitFor, within } from 'storybook/test';

import type { ConsentContainer } from '../../../packages/sdk/core/src/libs/consent-layout.model';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt/prompt.vue';
import { storybookVendors } from '../../storybook-consent-policy';
import {
	containerConfig,
	DialogDemoPage,
	regionSessionOptions,
} from './consent-ui-stories';
import type { Region } from './consent-ui-stories';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

interface SettingsStoryOptions {
	/** Start on the first layer instead of open settings. */
	flow?: boolean;
	container?: ConsentContainer;
	gpc?: boolean;
	phone?: boolean;
	edgeStyle?: 'inset' | 'flush';
}

const expectedContainer = function expectedContainer(
	container: ConsentContainer
): string {
	switch (container.type) {
		case 'card':
			return `card-${container.position ?? 'start'}`;
		case 'banner':
			return `banner-${container.edge ?? 'bottom'}`;
		case 'pill':
			return `pill-${container.edge ?? 'bottom'}`;
		default:
			return `drawer-${container.side ?? 'bottom'}`;
	}
};

const reopened = async (
	container: ConsentContainer = { position: 'start', type: 'card' },
	edgeStyle: 'inset' | 'flush' = 'inset'
) => {
	const root = await within(document.body).findByTestId('consent-banner-root');
	await waitFor(() => {
		expect(root).toHaveAttribute('data-reopened', 'true');
		expect(root).toHaveAttribute(
			'data-container',
			expectedContainer(container)
		);
		expect(root).toHaveAttribute(
			'data-edge-style',
			container.type === 'card' ? 'inset' : edgeStyle
		);
	});
	return root;
};

const settingsPlay =
	(
		regime: 'eu' | 'us',
		container?: ConsentContainer,
		edgeStyle?: 'inset' | 'flush'
	): Story['play'] =>
	async () => {
		const body = within(document.body);
		await reopened(container, edgeStyle);
		await expect(
			await body.findByTestId(
				regime === 'eu'
					? 'consent-banner-save-button'
					: 'consent-banner-done-button'
			)
		).toBeInTheDocument();
		await expect(
			body.getByTestId('consent-banner-settings-close')
		).toBeInTheDocument();
	};

const flowPlay =
	(
		container?: ConsentContainer,
		edgeStyle?: 'inset' | 'flush'
	): Story['play'] =>
	async () => {
		const body = within(document.body);
		const link =
			body.queryByTestId('consent-dialog-trigger') ??
			(await body.findByTestId('privacy-choices-link'));
		link.click();
		await reopened(container, edgeStyle);
	};

const meta = {
	component: ConsentBanner,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - VUE/Core/Consent Banner Settings',
} satisfies Meta<typeof ConsentBanner>;

export default meta;

type Story = StoryObj<typeof meta>;

const settingsStory = function settingsStory(
	region: Region,
	options: SettingsStoryOptions = {}
): Story {
	const container = options.container ?? { position: 'start', type: 'card' };
	const story: Story = {
		render: () => ({
			components: { ConsentBanner, DialogDemoPage },
			setup() {
				setupStorybookConsent(
					options.flow ? 'banner' : 'dialog',
					{
						...containerConfig(),
						vendors: storybookVendors,
					},
					regionSessionOptions(region, container, {
						edgeStyle: options.edgeStyle,
						gpc: options.gpc,
					})
				);
				return { flow: options.flow === true, region };
			},
			template:
				'<DialogDemoPage :region="region" :settings="flow" /><ConsentBanner />',
		}),
	};
	if (options.phone) {
		story.globals = { viewport: { isRotated: false, value: 'mobile2' } };
	}
	return story;
};

export const UsOptOut: Story = {
	...settingsStory('us-opt-out'),
	play: settingsPlay('us'),
};
export const UsWithGpc: Story = {
	...settingsStory('us-opt-out', { gpc: true }),
	play: settingsPlay('us'),
};
export const EU: Story = { ...settingsStory('eu'), play: settingsPlay('eu') };

export const PhoneUs: Story = {
	...settingsStory('us-opt-out', { phone: true }),
	play: settingsPlay('us'),
};
export const PhoneEu: Story = {
	...settingsStory('eu', { phone: true }),
	play: settingsPlay('eu'),
};
export const PhoneFlushBar: Story = {
	...settingsStory('eu', {
		container: { edge: 'bottom', type: 'banner' },
		edgeStyle: 'flush',
		phone: true,
	}),
	play: settingsPlay('eu', { edge: 'bottom', type: 'banner' }, 'flush'),
};

export const FullFlowEU: Story = {
	...settingsStory('eu', { flow: true }),
	play: flowPlay(),
};
export const FullFlowUs: Story = {
	...settingsStory('us-notice', {
		container: { edge: 'bottom', type: 'banner' },
		flow: true,
	}),
	play: flowPlay({ edge: 'bottom', type: 'banner' }),
};
