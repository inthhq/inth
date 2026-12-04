import type { Meta, StoryObj } from '@storybook/html-vite';
import { expect, waitFor, within } from 'storybook/test';

import type { ConsentContainer } from '../../../packages/sdk/core/src/libs/consent-layout.model';
import { renderAstroStory, whenPromptReady } from './render-astro-story';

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
		// The page's links come from server HTML and only work once the
		// client has booted, which React's links do from their first render.
		await whenPromptReady();
		const link =
			body.queryByTestId('consent-dialog-trigger') ??
			(await body.findByTestId('privacy-choices-link'));
		link.click();
		await reopened(container, edgeStyle);
	};

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ASTRO/Core/Consent Banner Settings',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const story = (id: string, play: Story['play'], phone = false): Story => {
	const result: Story = {
		play,
		render: () => renderAstroStory(`consent-banner-settings--${id}`),
	};
	if (phone) {
		result.globals = { viewport: { isRotated: false, value: 'mobile2' } };
	}
	return result;
};

export const UsOptOut: Story = story('us-opt-out', settingsPlay('us'));
export const UsWithGpc: Story = story('us-with-gpc', settingsPlay('us'));
export const EU: Story = story('eu', settingsPlay('eu'));
export const PhoneUs: Story = story('phone-us', settingsPlay('us'), true);
export const PhoneEu: Story = story('phone-eu', settingsPlay('eu'), true);
export const PhoneFlushBar: Story = story(
	'phone-flush-bar',
	settingsPlay('eu', { edge: 'bottom', type: 'banner' }, 'flush'),
	true
);
export const FullFlowEU: Story = story('full-flow-eu', flowPlay());
export const FullFlowUs: Story = story(
	'full-flow-us',
	flowPlay({ edge: 'bottom', type: 'banner' })
);
