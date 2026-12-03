import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentBanner } from '@inth/angular';
import { ConsentDialogTrigger } from '@inth/angular/consent-dialog-trigger';
import type {
	ConsentDialogTriggerPosition,
	ConsentDialogTriggerSize,
	ConsentDialogTriggerVisibility,
} from '@inth/angular/consent-dialog-trigger';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import {
	consentApplication,
	editableConsentOptions,
	editableStoredConsent,
} from './storybook-consent-fixtures';

interface TriggerStoryArgs {
	defaultPosition?: ConsentDialogTriggerPosition;
	size?: ConsentDialogTriggerSize;
	showWhen?: ConsentDialogTriggerVisibility;
}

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
	args: {
		defaultPosition: 'bottom-right',
		showWhen: 'always',
		size: 'md',
	},
	parameters: {
		layout: 'fullscreen',
	},
	render: (args) => ({
		applicationConfig: consentApplication({
			options: editableConsentOptions,
			storedConsent: editableStoredConsent,
		}),
		moduleMetadata: {
			imports: [ConsentBanner, ConsentDialogTrigger],
		},
		props: args,
		template: `
			<inth-consent-banner />
			<inth-consent-dialog-trigger
				[defaultPosition]="defaultPosition"
				[showWhen]="showWhen"
				[size]="size"
			/>
		`,
	}),
	title: 'COMPONENTS - ANGULAR/Core/Consent Banner Trigger',
} satisfies Meta<TriggerStoryArgs>;

export default meta;

type Story = StoryObj<TriggerStoryArgs>;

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
