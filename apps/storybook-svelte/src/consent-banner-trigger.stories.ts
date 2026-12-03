import type { Meta, StoryObj } from '@storybook/svelte-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import ConsentBannerTriggerStory from './consent-banner-trigger-story.svelte';

/** The trigger reopens the banner with its settings. */
const triggerReopensBanner: Story['play'] = async () => {
	const body = within(document.body);
	await userEvent.click(await body.findByTestId('consent-dialog-trigger'));
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
};

/** Focus moves into the reopened banner, and Escape gives it back to the trigger. */
const settingsFocusManagement: Story['play'] = async () => {
	const body = within(document.body);
	const trigger = await body.findByTestId('consent-dialog-trigger');
	(trigger as HTMLElement).focus();
	await userEvent.click(trigger);
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root.contains(document.activeElement)).toBe(true));
	await userEvent.keyboard('{Escape}');
	await waitFor(() =>
		expect(
			document.activeElement?.closest('[data-testid="consent-dialog-trigger"]')
		).not.toBeNull()
	);
};

const meta = {
	component: ConsentBannerTriggerStory,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - SVELTE/Core/Consent Banner Trigger',
} satisfies Meta<ConsentBannerTriggerStory>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: triggerReopensBanner,
};

export const SettingsFocusManagement: Story = {
	play: settingsFocusManagement,
};

export const Mobile: Story = {
	args: {
		defaultPosition: 'bottom-left',
		size: 'sm',
	},
	parameters: {
		viewport: {
			defaultViewport: 'mobile1',
		},
	},
};
