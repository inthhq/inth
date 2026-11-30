/**
 * The stock `<inth-consent-dialog>` on the policies session.
 */
import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';
import { ConsentDialog } from '@inth/angular/consent-dialog';
import {
	dialogContract,
	dialogEscapeCloses,
	optInConfirmation,
	optInConfirmationConfirmedRights,
	optOutGpcLocked,
	saveFlow,
} from '@inth/conformance/play/consent-dialog';
import type { ConsentContainer } from '@inth/sdk/engine';
import { expect, waitFor, within } from 'storybook/test';

import { storybookPlaceForRegion } from '../../storybook-session-policy';
import {
	demoPage,
	StorybookOpenDialog,
	StorybookSettingsLink,
} from './story-page';
import {
	consentApplication,
	editableConsentOptions,
	editableStoredConsent,
} from './storybook-consent-fixtures';

interface DialogStoryArgs {
	open?: boolean;
	withBanner?: boolean;
	useStoredConsent?: boolean;
}

const openDialogTemplate = `<inth-consent-dialog [disableAnimation]="true" [open]="true" />`;

type Region = 'eu' | 'us-opt-in' | 'us-notice' | 'us-opt-out';

const pageLinks = (region: Region): string => {
	if (region === 'eu') {
		return '<storybook-settings-link label="Privacy settings" />';
	}
	if (region === 'us-opt-in') {
		return '<storybook-settings-link label="Your Privacy Choices" />';
	}
	return '<inth-privacy-choices-link />';
};

interface DialogStoryOptions {
	/** Start on the banner instead of the open dialog. */
	flow?: boolean;
	container?: ConsentContainer;
	gpc?: boolean;
	phone?: boolean;
	edgeStyle?: 'inset' | 'flush';
}

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	render: (args) => ({
		applicationConfig: consentApplication({
			options: editableConsentOptions,
			storedConsent: args.useStoredConsent ? editableStoredConsent : undefined,
		}),
		moduleMetadata: {
			imports: [ConsentBanner, ConsentDialog, PrivacyChoicesLink],
		},
		props: args,
		template: `
			@if (withBanner) {
				<inth-privacy-choices-link />
				<inth-consent-banner />
			}
			<inth-consent-dialog [open]="open" />
		`,
	}),
	title: 'COMPONENTS - ANGULAR/Core/Consent Dialog',
} satisfies Meta<DialogStoryArgs>;

export default meta;

type Story = StoryObj<DialogStoryArgs>;

const dialogStory = function dialogStory(
	region: Region,
	options: DialogStoryOptions = {}
): Story {
	const story: Story = {
		render: () => ({
			applicationConfig: consentApplication({
				options: {
					...editableConsentOptions,
					legalLinks: {
						cookiePolicy: { href: '#cookies' },
						privacyPolicy: { href: '#privacy' },
					},
				},
				sessionOptions: {
					gpc: options.gpc,
					place: storybookPlaceForRegion(region),
					presentation: {
						block: false,
						close: false,
						container: options.container ?? {
							position: 'start',
							type: 'card',
						},
						edgeStyle: options.edgeStyle ?? 'inset',
					},
				},
			}),
			moduleMetadata: {
				imports: [
					ConsentBanner,
					ConsentDialog,
					StorybookOpenDialog,
					PrivacyChoicesLink,
					StorybookSettingsLink,
				],
			},
			template: `${demoPage(pageLinks(region), 'dialog')}<inth-consent-banner /><inth-consent-dialog />${
				options.flow ? '' : '<storybook-open-dialog />'
			}`,
		}),
	};
	if (options.phone) {
		story.globals = { viewport: { isRotated: false, value: 'mobile2' } };
	}
	return story;
};

export const Default: Story = {
	args: {
		open: true,
		useStoredConsent: true,
	},
	play: async () => {
		const card = await within(document.body).findByTestId(
			'consent-dialog-card'
		);
		await waitFor(() => expect(getComputedStyle(card).opacity).toBe('1'));
	},
};

export const DialogContract: Story = {
	args: {
		withBanner: true,
	},
	play: dialogContract,
};

export const SaveFlow: Story = {
	args: {
		withBanner: true,
	},
	play: saveFlow,
};

export const DialogEscapeCloses: Story = {
	args: {
		withBanner: true,
	},
	play: dialogEscapeCloses,
};

export const OptOutNotOptedOut: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const OptOutHonoredByRequest: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'request',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const OptOutConfirmedSaleAndShare: Story = {
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'confirmed',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const OptOutGpcLocked: Story = {
	play: optOutGpcLocked,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'gpc',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'privacy-choices' },
			},
			sessionOptions: { gpc: true, place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const OptInConfirmation: Story = {
	play: optInConfirmation,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'request',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const OptInConfirmationConfirmedRights: Story = {
	play: optInConfirmationConfirmedRights,
	render: () => ({
		applicationConfig: consentApplication({
			optOut: 'confirmed',
			options: {
				...editableConsentOptions,
				presentation: { optOutLink: 'do-not-sell' },
			},
			sessionOptions: { place: 'US-CA' },
		}),
		moduleMetadata: {
			imports: [ConsentDialog],
		},
		template: openDialogTemplate,
	}),
};

export const UsOptOut: Story = dialogStory('us-opt-out');
export const UsOptIn: Story = dialogStory('us-opt-in');
export const UsWithGpc: Story = dialogStory('us-opt-out', { gpc: true });
export const EU: Story = dialogStory('eu');

export const PhoneUsPreferencesSheet: Story = dialogStory('us-opt-out', {
	phone: true,
});
export const PhoneEuVendorSheets: Story = dialogStory('eu', { phone: true });
export const PhoneFlushSheets: Story = dialogStory('us-opt-in', {
	edgeStyle: 'flush',
	phone: true,
});

export const FullFlowEU: Story = dialogStory('eu', { flow: true });
export const FullFlowUsOptIn: Story = dialogStory('us-opt-in', { flow: true });
export const FullFlowUsNotice: Story = dialogStory('us-notice', {
	container: { edge: 'bottom', type: 'banner' },
	flow: true,
});
