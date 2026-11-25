import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';
import { sessionCustomizeOpen } from '@inth/conformance/play/consent-session';
import { createConsentSession } from '@inth/sdk-core/session';
import type { Meta, StoryObj } from '@storybook/html-vite';

import { renderAstroStory } from './render-astro-story';

/** A contract-2 session on mocked v2 routes; the surfaces render once it starts. */
const sessionFor = function sessionFor(place: V2Place, gpc = false) {
	const session = createConsentSession({
		age: place === 'joint' ? { atLeast: 13, below: 16 } : undefined,
		contract: 2,
		cookie: null,
		indexedDB: null,
		locks: null,
		readGpc: () => gpc,
		setTimer: null,
		storage: null,
		transport: createMockV2Transport(place),
	});
	void session.start();
	return session;
};

const meta = {
	parameters: {
		layout: 'fullscreen',
	},
	title: 'COMPONENTS - ASTRO/Core/Consent Session (Astro, contract 2)',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings. */
export const GermanyChoice: Story = {
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('DE') }),
};

/** US-CA: a notice with the right link, its status and the GPC status line. */
export const CaliforniaNotice: Story = {
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('US-CA', true),
		}),
};

/** GB: a choice for marketing; measurement objectable from settings. */
export const UnitedKingdom: Story = {
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('GB') }),
};

/** A 13–15 year old: the guardian step needs a parent or guardian. */
export const JointConsent: Story = {
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('joint'),
		}),
};

/** DE with Customize pressed: the settings rows and footer open in place. */
export const CustomizeOpen: Story = {
	play: sessionCustomizeOpen,
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('DE') }),
};
