import {
	dialogContract,
	dialogEscapeCloses,
	optInConfirmation,
	optInConfirmationConfirmedRights,
	optOutGpcLocked,
	saveFlow,
} from '@inth/conformance/play/consent-dialog';
import type { Meta, StoryObj } from '@storybook/vue3-vite';

import type { ConsentContainer } from '../../../packages/sdk/core/src/libs/consent-layout.model';
import ConsentDialog from '../../../packages/sdk/vue/src/runtime/components/dialog/manager.vue';
import PrivacyChoicesLink from '../../../packages/sdk/vue/src/runtime/components/privacy-choices-link.vue';
import ConsentBanner from '../../../packages/sdk/vue/src/runtime/components/prompt/prompt.vue';
import {
	containerConfig,
	DialogDemoPage,
	regionSessionOptions,
} from './consent-ui-stories';
import type { Region } from './consent-ui-stories';
import {
	useStorybookConsent as setupStorybookConsent,
	useStorybookOptOutConsent as setupStorybookOptOutConsent,
} from './storybook-consent-fixtures';

const meta = {
	component: ConsentDialog,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - VUE/Core/Consent Dialog',
} satisfies Meta<typeof ConsentDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookConsent('dialog');
		},
		template: '<ConsentDialog />',
	}),
};

/** The banner, the dialog, and the page's "Your Privacy Choices" link that opens it. */
const bannerAndDialog = () => ({
	components: { ConsentBanner, ConsentDialog, PrivacyChoicesLink },
	setup() {
		setupStorybookConsent('banner');
	},
	template: '<PrivacyChoicesLink /><ConsentBanner /><ConsentDialog />',
});

export const DialogContract: Story = {
	play: dialogContract,
	render: bannerAndDialog,
};

export const SaveFlow: Story = {
	play: saveFlow,
	render: bannerAndDialog,
};

export const DialogEscapeCloses: Story = {
	play: dialogEscapeCloses,
	render: bannerAndDialog,
};

/** Opt-out policy before the visitor opts out. */
export const OptOutNotOptedOut: Story = {
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('none', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

/** Opted out by a click. */
export const OptOutHonoredByRequest: Story = {
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('request', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

/** Opted out with sale and sharing confirmed. */
export const OptOutConfirmedSaleAndShare: Story = {
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('confirmed', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

/** Opted out by an active GPC signal. */
export const OptOutGpcLocked: Story = {
	play: optOutGpcLocked,
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('gpc', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'privacy-choices' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

/** Two-step opt-in: Allow on the sale-and-sharing row asks first. */
export const OptInConfirmation: Story = {
	play: optInConfirmation,
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('request', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

/** Two-step opt-in confirmation dialog when the refused rights are confirmed. */
export const OptInConfirmationConfirmedRights: Story = {
	play: optInConfirmationConfirmedRights,
	render: () => ({
		components: { ConsentDialog },
		setup() {
			setupStorybookOptOutConsent('confirmed', {
				activeUI: 'dialog',
				configOverrides: {
					presentation: { optOutLink: 'do-not-sell' },
				},
			});
		},
		template: '<ConsentDialog disable-animation />',
	}),
};

interface DialogStoryOptions {
	/** Start on the banner instead of the open dialog. */
	flow?: boolean;
	container?: ConsentContainer;
	gpc?: boolean;
	phone?: boolean;
	edgeStyle?: 'inset' | 'flush';
}

const dialogStory = function dialogStory(
	region: Region,
	options: DialogStoryOptions = {}
): Story {
	const story: Story = {
		render: () => ({
			components: { ConsentBanner, ConsentDialog, DialogDemoPage },
			setup() {
				setupStorybookConsent(
					options.flow ? 'banner' : 'dialog',
					containerConfig(),
					regionSessionOptions(
						region,
						options.container ?? { position: 'start', type: 'card' },
						{ edgeStyle: options.edgeStyle, gpc: options.gpc }
					)
				);
				return { region };
			},
			template:
				'<DialogDemoPage :region="region" /><ConsentBanner /><ConsentDialog />',
		}),
	};
	if (options.phone) {
		story.globals = { viewport: { isRotated: false, value: 'mobile2' } };
	}
	return story;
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
