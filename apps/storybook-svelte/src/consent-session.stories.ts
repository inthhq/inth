import {
	sessionCustomizeOpen,
	sessionDialogOpen,
} from '@inth/conformance/play/consent-session';
import type { Meta, StoryObj } from '@storybook/svelte-vite';

import ConsentSessionStory from './consent-session-story.svelte';

/**
 * The stock components from a contract-2 envelope, on mocked v2 routes.
 * The project config's presentation lays the banner out (each place has
 * its own; `presentation` replaces it), and every word is the pack's.
 */
const meta = {
	component: ConsentSessionStory,
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - SVELTE/Core/Consent Session (contract 2)',
} satisfies Meta<ConsentSessionStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings. Card, start. */
export const GermanyChoice: Story = { args: { place: 'DE' } };

/** US-CA: a notice with the right link, its status and the GPC status line. Banner, bottom, flush. */
export const CaliforniaNotice: Story = { args: { gpc: true, place: 'US-CA' } };

/** GB: a choice for marketing; measurement objectable from the persistent settings link. Drawer, end. */
export const UnitedKingdom: Story = { args: { place: 'GB' } };

/**
 * GB with only an objectable use: no first layer, so no banner; the
 * persistent settings link opens settings. The project config's Card at
 * the end would lay a banner out.
 */
export const UnitedKingdomObjection: Story = {
	args: { place: 'GB-objection' },
};

/** GB with the objection on the first layer, as a switch on the banner. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	args: { place: 'GB-first-layer' },
};

/** A 13–15 year old: the guardian step needs a parent or guardian. Drawer, bottom, flush. */
export const JointConsent: Story = { args: { place: 'joint' } };

/** DE with a project config that centres a Card, which always blocks the page. Card, centre. */
export const CentredCard: Story = {
	args: {
		place: 'DE',
		presentation: {
			container: { position: 'center', type: 'card' },
			edgeStyle: 'inset',
		},
	},
};

/** DE with Customize pressed: the settings rows and footer open in place. Card, start. */
export const CustomizeOpen: Story = {
	args: { place: 'DE' },
	play: sessionCustomizeOpen,
};

/** DE after the first layer's choice: the Privacy Choices dialog from the trigger. */
export const PrivacyChoicesDialogOpen: Story = {
	args: { place: 'DE' },
	play: sessionDialogOpen,
};
