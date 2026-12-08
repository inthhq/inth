/**
 * The "Your Privacy Choices" settings, drawn in `<inth-consent-banner>` on
 * the policies session.
 */
import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';
import type { ConsentContainer } from '@inth/sdk/engine';
import { expect, waitFor, within } from 'storybook/test';

import { storybookVendors } from '../../storybook-consent-policy';
import { storybookPlaceForRegion } from '../../storybook-session-policy';
import {
	demoPage,
	StorybookOpenDialog,
	StorybookSettingsLink,
} from './story-page';
import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

type Region = 'eu' | 'us-opt-in' | 'us-notice' | 'us-opt-out';

/**
 * The page's links. A US footer link exercises the opt-out right it is
 * named after, so `settings` adds the site's own link to settings beside it.
 */
const pageLinks = (region: Region, settings = false): string => {
	if (region === 'eu') {
		return '<storybook-settings-link label="Privacy settings" />';
	}
	if (region === 'us-opt-in') {
		return '<storybook-settings-link label="Your Privacy Choices" />';
	}
	return settings
		? '<inth-privacy-choices-link /><storybook-settings-link label="Privacy settings" />'
		: '<inth-privacy-choices-link />';
};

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
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ANGULAR/Core/Consent Banner Settings',
} satisfies Meta;

export default meta;

type Story = StoryObj;

const settingsStory = function settingsStory(
	region: Region,
	options: SettingsStoryOptions = {}
): Story {
	const container = options.container ?? {
		position: 'start',
		type: 'card',
	};
	const story: Story = {
		render: () => ({
			applicationConfig: consentApplication({
				options: {
					...editableConsentOptions,
					legalLinks: {
						cookiePolicy: { href: '#cookies' },
						privacyPolicy: { href: '#privacy' },
					},
					vendors: storybookVendors,
				},
				sessionOptions: {
					gpc: options.gpc,
					place: storybookPlaceForRegion(region),
					presentation: {
						block: false,
						close: false,
						container,
						edgeStyle: options.edgeStyle ?? 'inset',
					},
				},
			}),
			moduleMetadata: {
				imports: [
					ConsentBanner,
					StorybookOpenDialog,
					PrivacyChoicesLink,
					StorybookSettingsLink,
				],
			},
			template: `${demoPage(pageLinks(region, options.flow), 'dialog')}<inth-consent-banner />${
				options.flow ? '' : '<storybook-open-dialog />'
			}`,
		}),
	};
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
