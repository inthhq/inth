import {
	expandedCategories,
	expandedVendors,
} from '@inth/conformance/play/consent-widget';
import type { Meta, StoryObj } from '@storybook/svelte-vite';
import { expect, waitFor } from 'storybook/test';

import ConsentWidgetOptOutStory from './consent-widget-opt-out-story.svelte';
import ConsentWidgetStory from './consent-widget-story.svelte';
import ConsentWidgetVendorsStory from './consent-widget-vendors-story.svelte';

const meta = {
	component: ConsentWidgetStory,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - SVELTE/Core/Consent Widget',
} satisfies Meta<ConsentWidgetStory>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ExpandedCategories: Story = {
	play: expandedCategories,
};

/** Policy-declared services nested under their categories. */
export const WithVendors: Story = {
	render: () => ({ Component: ConsentWidgetVendorsStory }),
};

/** Marketing expanded, one service turned off in the draft. */
export const WithVendorsExpanded: Story = {
	...WithVendors,
	play: expandedVendors,
};

/** Under an opt-out policy before the visitor opts out. */
export const OptOutNotOptedOut: Story = {
	render: () => ({
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'not-opted-out' },
	}),
};

/** Durable opt-out honored by a visitor request. */
export const OptOutHonoredByRequest: Story = {
	render: () => ({
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'request' },
	}),
};

/** Durable opt-out with sale and sharing confirmed. */
export const OptOutConfirmedSaleAndShare: Story = {
	render: () => ({
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'confirmed' },
	}),
};

/** Durable opt-out honored by a visitor request with the two-step lift control. */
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
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'request' },
	}),
};

/** Durable opt-out honored by an active GPC signal. */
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
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'gpc' },
	}),
};

/** Account-held opt-out. */
export const OptOutHeldByAccount: Story = {
	render: () => ({
		Component: ConsentWidgetOptOutStory,
		props: { kind: 'account' },
	}),
};
