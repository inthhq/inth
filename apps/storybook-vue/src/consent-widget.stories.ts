import {
	expandedCategories,
	expandedVendors,
} from '@inth/conformance/play/consent-widget';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, waitFor } from 'storybook/test';

import ConsentWidget from '../../../packages/sdk/vue/src/runtime/components/preferences.vue';
import { storybookVendorStoredConsent } from '../../storybook-consent-policy';
import {
	useStorybookConsent as setupStorybookConsent,
	useStorybookOptOutConsent as setupStorybookOptOutConsent,
} from './storybook-consent-fixtures';

const meta = {
	component: ConsentWidget,
	parameters: {
		layout: 'centered',
	},
	title: 'COMPONENTS - VUE/Core/Consent Widget',
} satisfies Meta<typeof ConsentWidget>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookConsent(null);
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

export const ExpandedCategories: Story = {
	play: expandedCategories,
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookConsent(null);
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

/** Policy-declared services nested under their categories. */
export const WithVendors: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookConsent(
				null,
				undefined,
				{ place: 'DE', withServices: true },
				storybookVendorStoredConsent
			);
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

/** Marketing expanded, one service turned off in the draft. */
export const WithVendorsExpanded: Story = {
	...WithVendors,
	play: expandedVendors,
};

/** Under an opt-out policy before the visitor opts out. */
export const OptOutNotOptedOut: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('none', {
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

/** Durable opt-out honored by a visitor request. */
export const OptOutHonoredByRequest: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('request', {
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

/** Durable opt-out with sale and sharing confirmed. */
export const OptOutConfirmedSaleAndShare: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('confirmed', {
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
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
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('request', {
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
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
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('gpc');
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};

/** Account-held opt-out. */
export const OptOutHeldByAccount: Story = {
	render: () => ({
		components: { ConsentWidget },
		setup() {
			setupStorybookOptOutConsent('account');
		},
		template: '<div style="width: 32rem;"><ConsentWidget /></div>',
	}),
};
