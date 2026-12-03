import type { Meta, StoryObj } from '@storybook/svelte-vite';
import { expect, waitFor, within } from 'storybook/test';

import type { ConsentContainer } from '../../../packages/sdk/core/src/libs/consent-layout.model';
import ConsentDialogRegionStory from './consent-dialog-region-story.svelte';
import type { StoryRegion as Region } from './consent-story-policies';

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
	component: ConsentDialogRegionStory,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - SVELTE/Core/Consent Banner Settings',
} satisfies Meta<typeof ConsentDialogRegionStory>;

export default meta;

type Story = StoryObj<typeof meta>;

const settingsStory = function settingsStory(
	region: Region,
	options: SettingsStoryOptions = {}
): Story {
	const story: Story = {
		render: () => ({
			Component: ConsentDialogRegionStory,
			props: {
				container: options.container,
				edgeStyle: options.edgeStyle,
				flow: options.flow,
				gpc: options.gpc,
				region,
			},
		}),
	};
	if (options.gpc) {
		story.beforeEach = () => {
			const previous = Object.getOwnPropertyDescriptor(
				navigator,
				'globalPrivacyControl'
			);
			Object.defineProperty(navigator, 'globalPrivacyControl', {
				configurable: true,
				value: true,
			});
			return () => {
				if (previous) {
					Object.defineProperty(navigator, 'globalPrivacyControl', previous);
				} else {
					Reflect.deleteProperty(navigator, 'globalPrivacyControl');
				}
			};
		};
	}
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
