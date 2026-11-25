import {
	sessionCustomizeOpen,
	sessionDialogOpen,
} from '@inth/conformance/play/consent-session';
import type { Meta, StoryObj } from '@storybook/svelte-vite';

import ConsentSessionStory from './consent-session-story.svelte';

/**
 * The stock components from a contract-2 envelope, on mocked v2 routes.
 * Each place lays the banner out in the container its project config
 * chose, and every word is the pack's (stock English wording).
 */
const meta = {
	component: ConsentSessionStory,
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - SVELTE/Core/Consent Session (contract 2)',
} satisfies Meta<ConsentSessionStory>;

export default meta;

type Story = StoryObj<typeof meta>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings, in a Card at the start corner. */
export const GermanyChoice: Story = { args: { place: 'DE' } };

/** US-CA: a notice with the right link, its status and the GPC status line, in a flush Banner at the bottom. */
export const CaliforniaNotice: Story = { args: { gpc: true, place: 'US-CA' } };

/** GB: a choice for marketing in a Drawer at the end side; measurement objectable from the persistent settings link. */
export const UnitedKingdom: Story = { args: { place: 'GB' } };

/** A 13–15 year old, in a flush Drawer at the bottom: the guardian step needs a parent or guardian. */
export const JointConsent: Story = { args: { place: 'joint' } };

/** DE with Customize pressed: the settings rows and footer open in place in the Card. */
export const CustomizeOpen: Story = {
	args: { place: 'DE' },
	play: sessionCustomizeOpen,
};

/** DE after the first layer's choice: the Privacy Choices dialog from the trigger. */
export const PrivacyChoicesDialogOpen: Story = {
	args: { place: 'DE' },
	play: sessionDialogOpen,
};
