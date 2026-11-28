/**
 * The stock `<inth-consent-banner>` on the policies session.
 */
import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import {
	ConsentBanner,
	PrivacyChoicesLink as PrivacyChoicesFooterLink,
} from '@inth/angular';
import { ConsentDialog } from '@inth/angular/consent-dialog';
import {
	bannerAcceptViaKeyboard,
	bannerContract,
	bannerFocusManagement,
	bannerToDialogFlow,
} from '@inth/conformance/play/consent-banner';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	OptOutLinkVariant,
} from '@inth/sdk/engine';

import { storybookPlaceForRegion } from '../../storybook-session-policy';
import { demoPage } from './story-page';
import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

interface BannerStoryArgs {
	includeDialog?: boolean;
	blockUntilChoice?: boolean;
	notice?: boolean;
	optOutLink?: OptOutLinkVariant;
	disableAnimation?: boolean;
}

type Region = 'eu' | 'us-opt-in' | 'us-notice';

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	render: (args) => {
		const storyOptions: Record<string, unknown> = {
			...editableConsentOptions,
			disableAnimation: args.disableAnimation,
		};
		if (args.optOutLink) {
			storyOptions.presentation = { optOutLink: args.optOutLink };
		}
		return {
			applicationConfig: consentApplication({
				options: storyOptions,
			sessionOptions: {
				place: args.notice ? 'US-CA' : 'DE',
				presentation: args.blockUntilChoice
					? {
							block: true,
							close: false,
							container: { position: 'start', type: 'card' },
							edgeStyle: 'inset',
						}
					: undefined,
			},
		}),
		moduleMetadata: {
			imports: [ConsentBanner, ConsentDialog],
		},
		props: args,
		template: `
			<inth-consent-banner
				[disableAnimation]="disableAnimation"
				[blockUntilChoice]="blockUntilChoice"
			/>
			@if (includeDialog || notice) {
				<inth-consent-dialog [disableAnimation]="disableAnimation" />
			}
		`,
	};
	},
	title: 'COMPONENTS - ANGULAR/Core/Consent Banner',
} satisfies Meta<BannerStoryArgs>;

export default meta;

type Story = StoryObj<BannerStoryArgs>;

const containerStory = function containerStory(
	region: Region,
	container: ConsentContainer,
	options: { blockUntilChoice?: boolean; edgeStyle?: ConsentEdgeStyle } = {}
): Story {
	return {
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
					place: storybookPlaceForRegion(region),
					presentation: {
						block: options.blockUntilChoice ?? false,
						close: false,
						container,
						edgeStyle: options.edgeStyle ?? 'inset',
					},
				},
			}),
			moduleMetadata: {
				imports: [ConsentBanner, PrivacyChoicesFooterLink],
			},
			template: `${demoPage(
				'<inth-privacy-choices-link />'
			)}<inth-consent-banner />`,
		}),
	};
};

export const Default: Story = {};

export const BannerToDialogFlow: Story = {
	args: {
		includeDialog: true,
	},
	play: bannerToDialogFlow,
};

export const BannerContract: Story = {
	play: bannerContract,
};

export const BannerAcceptViaKeyboard: Story = {
	play: bannerAcceptViaKeyboard,
};

export const BannerFocusManagement: Story = {
	args: {
		blockUntilChoice: true,
	},
	play: bannerFocusManagement,
};

export const Notice: Story = {
	args: {
		notice: true,
	},
};

export const OptOutLink: Story = {
	args: {
		disableAnimation: true,
		notice: true,
		optOutLink: 'do-not-sell',
	},
};

export const PrivacyChoicesLink: Story = {
	args: {
		disableAnimation: true,
		notice: true,
		optOutLink: 'privacy-choices',
	},
};
export const CardStartEU: Story = containerStory('eu', {
	position: 'start',
	type: 'card',
});
export const CardStartUsOptIn: Story = containerStory('us-opt-in', {
	position: 'start',
	type: 'card',
});
export const CardStartUsNotice: Story = containerStory('us-notice', {
	position: 'start',
	type: 'card',
});

export const CardEndEU: Story = containerStory('eu', {
	position: 'end',
	type: 'card',
});
export const CardEndUsOptIn: Story = containerStory('us-opt-in', {
	position: 'end',
	type: 'card',
});
export const CardEndUsNotice: Story = containerStory('us-notice', {
	position: 'end',
	type: 'card',
});

export const CardCenterEU: Story = containerStory('eu', {
	position: 'center',
	type: 'card',
});
export const CardCenterUsOptIn: Story = containerStory('us-opt-in', {
	position: 'center',
	type: 'card',
});
export const CardCenterUsNotice: Story = containerStory('us-notice', {
	position: 'center',
	type: 'card',
});

export const BannerBottomEU: Story = containerStory('eu', {
	edge: 'bottom',
	type: 'banner',
});
export const BannerBottomUsOptIn: Story = containerStory('us-opt-in', {
	edge: 'bottom',
	type: 'banner',
});
export const BannerBottomUsNotice: Story = containerStory('us-notice', {
	edge: 'bottom',
	type: 'banner',
});

export const BannerTopEU: Story = containerStory('eu', {
	edge: 'top',
	type: 'banner',
});
export const BannerTopUsOptIn: Story = containerStory('us-opt-in', {
	edge: 'top',
	type: 'banner',
});
export const BannerTopUsNotice: Story = containerStory('us-notice', {
	edge: 'top',
	type: 'banner',
});

export const DrawerBottomEU: Story = containerStory('eu', {
	side: 'bottom',
	type: 'drawer',
});
export const DrawerBottomUsOptIn: Story = containerStory('us-opt-in', {
	side: 'bottom',
	type: 'drawer',
});
export const DrawerBottomUsNotice: Story = containerStory('us-notice', {
	side: 'bottom',
	type: 'drawer',
});

export const DrawerTopEU: Story = containerStory('eu', {
	side: 'top',
	type: 'drawer',
});
export const DrawerTopUsOptIn: Story = containerStory('us-opt-in', {
	side: 'top',
	type: 'drawer',
});
export const DrawerTopUsNotice: Story = containerStory('us-notice', {
	side: 'top',
	type: 'drawer',
});

export const DrawerStartEU: Story = containerStory('eu', {
	side: 'start',
	type: 'drawer',
});
export const DrawerStartUsOptIn: Story = containerStory('us-opt-in', {
	side: 'start',
	type: 'drawer',
});
export const DrawerStartUsNotice: Story = containerStory('us-notice', {
	side: 'start',
	type: 'drawer',
});

export const DrawerEndEU: Story = containerStory('eu', {
	side: 'end',
	type: 'drawer',
});
export const DrawerEndUsOptIn: Story = containerStory('us-opt-in', {
	side: 'end',
	type: 'drawer',
});
export const DrawerEndUsNotice: Story = containerStory('us-notice', {
	side: 'end',
	type: 'drawer',
});

export const BlockingCard: Story = containerStory(
	'eu',
	{ position: 'start', type: 'card' },
	{ blockUntilChoice: true }
);
export const BlockingBanner: Story = containerStory(
	'eu',
	{ edge: 'bottom', type: 'banner' },
	{ blockUntilChoice: true }
);
export const BlockingDrawerBottom: Story = containerStory(
	'eu',
	{ side: 'bottom', type: 'drawer' },
	{ blockUntilChoice: true }
);
export const BlockingDrawerStart: Story = containerStory(
	'eu',
	{ side: 'start', type: 'drawer' },
	{ blockUntilChoice: true }
);
export const FlushBannerBottom: Story = containerStory(
	'eu',
	{ edge: 'bottom', type: 'banner' },
	{ edgeStyle: 'flush' }
);
export const FlushDrawerBottom: Story = containerStory(
	'eu',
	{ side: 'bottom', type: 'drawer' },
	{ edgeStyle: 'flush' }
);
