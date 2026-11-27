import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect } from 'react';
import { expect, waitFor, within } from 'storybook/test';

import type { ConsentContainer } from '../../../packages/sdk/core/src/libs/consent-layout.model';
import {
	useHasConsentUI,
	useSetActiveUI,
} from '../../../packages/sdk/react/src/hooks';
import {
	ConsentBanner,
	PrivacyChoicesLink as PrivacyChoicesFooterLink,
} from '../../../packages/sdk/react/src/index';
import type { PolicyRule } from '../../../packages/sdk/schema/src/types';
import {
	storybookPolicy,
	storybookVendors,
} from '../../storybook-consent-policy';
import {
	editableConsentOptions,
	StorybookConsentProvider,
	storybookMode,
} from './storybook-consent-fixtures';

/*
 * The "Your Privacy Choices" settings, drawn in the banner: there is no
 * separate dialog. A page link, the trigger or a ConsentGate reopens the
 * banner in its own container with the choices open. These stories cover
 * the US opt-out and opt-in regimes, the US with a Global Privacy Control
 * signal, the EU, and phones. The "full flow" stories start on the first
 * layer; the page link reopens it. Each resolves its policy offline, so the
 * static build works without a backend.
 */
type Region = 'eu' | 'us-opt-in' | 'us-notice' | 'us-opt-out';

const US_GPC = { gpc: { denyCategories: ['marketing', 'measurement'] } };
const US_RIGHTS: PolicyRule['rights'] = [
	'disclosure',
	'preferences',
	'opt-out',
];

/** One offline rule per regime (§2). */
const POLICIES: Record<Region, PolicyRule> = {
	eu: { ...storybookPolicy, id: 'storybook-privacy-choices-dialog-eu' },
	'us-notice': {
		...storybookPolicy,
		id: 'storybook-privacy-choices-dialog-us-notice',
		model: 'opt-out',
		privacySignals: US_GPC,
		prompt: 'notice',
		rights: US_RIGHTS,
	},
	'us-opt-in': {
		...storybookPolicy,
		id: 'storybook-privacy-choices-dialog-us-opt-in',
		privacySignals: US_GPC,
		rights: US_RIGHTS,
	},
	'us-opt-out': {
		...storybookPolicy,
		id: 'storybook-privacy-choices-dialog-us-opt-out',
		model: 'opt-out',
		privacySignals: US_GPC,
		prompt: 'none',
		rights: US_RIGHTS,
	},
};

/** Opens settings once the page renders, as the page link would. */
const OpenOnMount = () => {
	const setActiveUI = useSetActiveUI();
	const ready = useHasConsentUI();
	useEffect(() => {
		if (ready) {
			setActiveUI('dialog');
		}
	}, [ready, setActiveUI]);
	return null;
};

/**
 * The site's own link to settings, where the stock "Your Privacy
 * Choices" link does not render: the EU, and US opt-in, where it needs an
 * opt-out right the visitor can use.
 */
const SettingsLink = ({ label }: { label: string }) => {
	const setActiveUI = useSetActiveUI();
	return (
		<button
			type="button"
			data-testid="consent-dialog-trigger"
			style={{
				background: 'none',
				border: 0,
				color: 'inherit',
				cursor: 'pointer',
				font: 'inherit',
				padding: 0,
				textDecoration: 'underline',
			}}
			onClick={() => setActiveUI('dialog')}
		>
			{label}
		</button>
	);
};

/** A plain page under the banner, with the persistent page links. */
const DemoPage = ({ region }: { region: Region }) => (
	<main
		style={{
			fontFamily: 'system-ui, sans-serif',
			lineHeight: 1.6,
			margin: '0 auto',
			maxWidth: 720,
			minHeight: '160vh',
			padding: '48px 24px',
		}}
	>
		<h1>Acme Outdoor</h1>
		<p>
			Tents, packs and stoves for every season. Browse the catalogue, read the
			field guides, or find a store near you.
		</p>
		<footer style={{ display: 'flex', gap: 24, marginTop: 48 }}>
			{region === 'eu' ? <SettingsLink label="Privacy settings" /> : null}
			{region === 'us-opt-in' ? (
				<SettingsLink label="Your Privacy Choices" />
			) : null}
			{region === 'eu' || region === 'us-opt-in' ? null : (
				<PrivacyChoicesFooterLink />
			)}
		</footer>
	</main>
);

interface SettingsStoryOptions {
	/** Start on the first layer instead of open settings. */
	flow?: boolean;
	container?: ConsentContainer;
	gpc?: boolean;
	phone?: boolean;
	edgeStyle?: 'inset' | 'flush';
}

const settingsStory = function settingsStory(
	region: Region,
	options: SettingsStoryOptions = {}
): Story {
	const story: Story = {
		render: () => (
			<StorybookConsentProvider
				options={{
					...editableConsentOptions,
					legalLinks: {
						cookiePolicy: { href: '#cookies' },
						privacyPolicy: { href: '#privacy' },
					},
					mode: storybookMode([POLICIES[region]]),
					presentation: {
						prompt: {
							container: options.container ?? {
								position: 'start',
								type: 'card',
							},
							edgeStyle: options.edgeStyle,
						},
					},
					vendors: storybookVendors,
				}}
			>
				<DemoPage region={region} />
				<ConsentBanner />
				{options.flow ? null : <OpenOnMount />}
			</StorybookConsentProvider>
		),
	};
	if (options.gpc) {
		// The signal must be on before the provider reads it.
		story.beforeEach = () => {
			const previous = Object.getOwnPropertyDescriptor(
				navigator,
				'globalPrivacyControl'
			);
			Object.defineProperty(navigator, 'globalPrivacyControl', {
				configurable: true,
				value: true,
			});
			return () => {
				if (previous) {
					Object.defineProperty(navigator, 'globalPrivacyControl', previous);
				} else {
					Reflect.deleteProperty(navigator, 'globalPrivacyControl');
				}
			};
		};
	}
	if (options.phone) {
		story.globals = { viewport: { isRotated: false, value: 'mobile2' } };
	}
	return story;
};

/** Settings open in the banner, in its own container. */
const reopened = async () => {
	const root = await within(document.body).findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
	return root;
};

/** EU settings save staged choices; US settings apply at once and end on Done. */
const settingsPlay =
	(regime: 'eu' | 'us'): Story['play'] =>
	async () => {
		const body = within(document.body);
		await reopened();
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

/**
 * From the page: its link reopens the banner with its settings, over the
 * first layer where one is owed (the EU) or on its own (the US).
 */
const flowPlay: Story['play'] = async () => {
	const body = within(document.body);
	const link =
		body.queryByTestId('consent-dialog-trigger') ??
		(await body.findByTestId('privacy-choices-link'));
	link.click();
	await reopened();
};

const meta = {
	component: ConsentBanner,
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - REACT/Core/Consent Banner Settings',
} satisfies Meta<typeof ConsentBanner>;

export default meta;

type Story = StoryObj<typeof meta>;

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
	play: settingsPlay('eu'),
};

export const FullFlowEU: Story = {
	...settingsStory('eu', { flow: true }),
	play: flowPlay,
};
export const FullFlowUs: Story = {
	...settingsStory('us-notice', {
		container: { edge: 'bottom', type: 'banner' },
		flow: true,
	}),
	play: flowPlay,
};
