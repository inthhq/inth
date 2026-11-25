import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
import { sessionCustomizeOpen } from '@inth/conformance/play/consent-session';
import { createConsentSession } from '@inth/sdk-core/session';
import type { Meta, StoryObj } from '@storybook/html-vite';

import { renderAstroStory } from './render-astro-story';

/**
 * A contract-2 session on mocked v2 routes; the surfaces render once it
 * starts. The project config's presentation lays the banner out (each
 * place has its own; `presentation` replaces it), and every word is the
 * pack's.
 */
const sessionFor = function sessionFor(
	place: V2Place,
	gpc = false,
	presentation?: V2Presentation
) {
	const session = createConsentSession({
		age: place === 'joint' ? { atLeast: 13, below: 16 } : undefined,
		contract: 2,
		cookie: null,
		indexedDB: null,
		locks: null,
		readGpc: () => gpc,
		setTimer: null,
		storage: null,
		transport: createMockV2Transport(place, Date.now, { presentation }),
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

/** DE: a choice with reject on the first layer and per-vendor rows in settings. Card, start. */
export const GermanyChoice: Story = {
	name: 'Germany choice · Card start',
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('DE') }),
};

/** US-CA: a notice with the right link, its status and the GPC status line. Banner, bottom, flush. */
export const CaliforniaNotice: Story = {
	name: 'California notice · Banner bottom (flush)',
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('US-CA', true),
		}),
};

/** GB: a choice for marketing; measurement objectable from settings. Drawer, end. */
export const UnitedKingdom: Story = {
	name: 'United Kingdom · Drawer end',
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('GB') }),
};

/**
 * GB with only an objectable operation: no first layer, so no banner, only
 * the settings link. Its project config names a Card, end.
 */
export const UnitedKingdomObjection: Story = {
	name: 'United Kingdom objection · settings link only (Card end)',
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('GB-objection'),
		}),
};

/** GB with every choice on the first layer. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	name: 'United Kingdom first layer · Banner top',
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('GB-first-layer'),
		}),
};

/** A 13–15 year old: the guardian step needs a parent or guardian. Drawer, bottom, flush. */
export const JointConsent: Story = {
	name: 'Joint consent · Drawer bottom (flush)',
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('joint'),
		}),
};

/** DE with a project config that centres a Card, which always blocks the page. */
export const CentredCard: Story = {
	name: 'Germany choice · Card centre (blocking)',
	render: () =>
		renderAstroStory('consent-banner--session', {
			session: sessionFor('DE', false, {
				container: { position: 'center', type: 'card' },
				edgeStyle: 'inset',
			}),
		}),
};

/** DE with Customize pressed: the settings rows and footer open in place. Card, start. */
export const CustomizeOpen: Story = {
	name: 'Customize open · Card start',
	play: sessionCustomizeOpen,
	render: () =>
		renderAstroStory('consent-banner--session', { session: sessionFor('DE') }),
};
