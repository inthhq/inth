import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import ConsentDialogTrigger from '../../../packages/sdk/vue/src/runtime/components/panel-trigger.vue';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt/prompt.vue';
import { useStorybookConsent as setupStorybookConsent } from './storybook-consent-fixtures';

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
	component: ConsentDialogTrigger,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - VUE/Core/Consent Banner Trigger',
} satisfies Meta<typeof ConsentDialogTrigger>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	play: triggerReopensBanner,
	render: () => ({
		components: { ConsentBanner, ConsentDialogTrigger },
		setup() {
			setupStorybookConsent(null, {
				triggerIcon: 'branding',
				triggerShowWhen: 'always',
			});
		},
		template: '<ConsentBanner /><ConsentDialogTrigger />',
	}),
};

export const SettingsFocusManagement: Story = {
	play: settingsFocusManagement,
	render: () => ({
		components: { ConsentBanner, ConsentDialogTrigger },
		setup() {
			setupStorybookConsent(null, {
				triggerIcon: 'branding',
				triggerShowWhen: 'always',
			});
		},
		template: '<ConsentBanner /><ConsentDialogTrigger />',
	}),
};

export const CustomOffset: Story = {
	beforeEach: () => {
		window.localStorage.removeItem('inth-trigger-position');
	},
	play: async () => {
		const trigger = await within(document.body).findByTestId(
			'consent-dialog-trigger'
		);
		await waitFor(() => {
			expect(trigger.getBoundingClientRect().right).toBe(
				window.innerWidth - 28
			);
			expect(trigger.getBoundingClientRect().bottom).toBe(
				window.innerHeight - 28
			);
		});
	},
	render: () => ({
		components: { ConsentDialogTrigger },
		setup() {
			setupStorybookConsent(null, {
				components: { trigger: { root: { style: '--cdt-offset: 28px' } } },
				triggerIcon: 'branding',
				triggerShowWhen: 'always',
			});
		},
		template: '<ConsentDialogTrigger />',
	}),
};
