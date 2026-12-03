import { sessionCustomizeOpen } from '@inth/conformance/play/consent-session';
import type { Meta, StoryObj } from '@storybook/html-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';

import { renderSessionStory, sessionFor } from './session-story';

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ASTRO/Core/Consent Session (Astro, contract 2)',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings. Card, start. */
export const GermanyChoice: Story = {
	name: 'Germany choice · Card start',
	render: () => renderSessionStory(sessionFor('DE')),
};

/** US-CA: a notice with the right link, its status and the GPC status line. Banner, bottom, flush. */
export const CaliforniaNotice: Story = {
	name: 'California notice · Banner bottom (flush)',
	render: () => renderSessionStory(sessionFor('US-CA', true)),
};

/** GB: a choice for marketing; measurement objectable from settings. Drawer, end. */
export const UnitedKingdom: Story = {
	name: 'United Kingdom · Drawer end',
	render: () => renderSessionStory(sessionFor('GB')),
};

/**
 * GB with only an objectable operation: no first layer, so no banner, only
 * the settings link. Its project config names a Card, end.
 */
export const UnitedKingdomObjection: Story = {
	name: 'United Kingdom objection · settings link only',
	render: () => renderSessionStory(sessionFor('GB-objection')),
};

/** GB with every choice on the first layer. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	name: 'United Kingdom first layer · Banner top',
	render: () => renderSessionStory(sessionFor('GB-first-layer')),
};

/** A 13–15 year old: the guardian step needs a parent or guardian. Drawer, bottom, flush. */
export const JointConsent: Story = {
	name: 'Joint consent · Drawer bottom (flush)',
	render: () => renderSessionStory(sessionFor('joint')),
};

/** DE with a project config that centres a Card, which always blocks the page. */
export const CentredCard: Story = {
	name: 'Germany choice · Card centre (blocking)',
	render: () =>
		renderSessionStory(
			sessionFor('DE', false, {
				container: { position: 'center', type: 'card' },
				edgeStyle: 'inset',
			})
		),
};

/** DE with Customize pressed: the settings rows and footer open in place. Card, start. */
export const CustomizeOpen: Story = {
	name: 'Customize open · Card start',
	play: sessionCustomizeOpen,
	render: () => renderSessionStory(sessionFor('DE')),
};

/** Reject, then the trigger reopens the banner with its settings. */
const sessionSettingsOpen: Story['play'] = async () => {
	const body = within(document.body);
	const reject = await body.findByTestId('consent-banner-reject-button');
	await waitFor(() => expect(reject).toBeVisible());
	await userEvent.click(reject);
	await waitFor(() =>
		expect(body.queryByTestId('consent-banner-root')).not.toBeInTheDocument()
	);
	const trigger = await body.findByTestId('consent-dialog-trigger');
	await userEvent.click(
		trigger.tagName === 'BUTTON'
			? trigger
			: (trigger.querySelector<HTMLElement>('button') ?? trigger)
	);
	const root = await body.findByTestId('consent-banner-root');
	await waitFor(() => expect(root).toHaveAttribute('data-reopened', 'true'));
};

export const PrivacyChoicesSettingsOpen: Story = {
	name: 'Privacy Choices settings open',
	play: sessionSettingsOpen,
	render: () => renderSessionStory(sessionFor('DE')),
};
