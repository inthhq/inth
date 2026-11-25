import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentBanner, provideConsentSession } from '@inth/angular';
import type { AngularConsentSession } from '@inth/angular';
import { ConsentDialog } from '@inth/angular/consent-dialog';
import { ConsentDialogTrigger } from '@inth/angular/consent-dialog-trigger';
import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
import {
	sessionCustomizeOpen,
	sessionDialogOpen,
} from '@inth/conformance/play/consent-session';
import { createConsentSession } from '@inth/sdk-core/session';

import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

interface SessionStoryArgs {
	place: V2Place;
	gpc?: boolean;
	/** Replaces the place's project-config presentation (`PLACE_PRESENTATION`). */
	presentation?: V2Presentation;
}

/** A started session on mocked v2 routes, as React's story starts one. */
const startSession = async function startSession({
	place,
	gpc = false,
	presentation,
}: SessionStoryArgs): Promise<AngularConsentSession> {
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
	await session.start();
	return session as unknown as AngularConsentSession;
};

/**
 * The stock components from a contract-2 envelope, on mocked v2 routes.
 * The project config's presentation lays the banner out (each place has
 * its own; `presentation` replaces it), and every word is the pack's.
 */
const meta = {
	loaders: [
		async ({ args }) => ({
			session: await startSession(args as SessionStoryArgs),
		}),
	],
	parameters: { layout: 'fullscreen' },
	render: (args, { loaded }) => {
		const { providers } = consentApplication({
			options: editableConsentOptions,
		});
		return {
			applicationConfig: {
				providers: [
					...providers,
					provideConsentSession(loaded['session'] as AngularConsentSession),
				],
			},
			moduleMetadata: {
				imports: [ConsentBanner, ConsentDialog, ConsentDialogTrigger],
			},
			props: args,
			template: `
				<inth-consent-banner />
				<inth-consent-dialog />
				<inth-consent-dialog-trigger />
			`,
		};
	},
	title: 'COMPONENTS - ANGULAR/Core/Consent Session (contract 2)',
} satisfies Meta<SessionStoryArgs>;

export default meta;

type Story = StoryObj<SessionStoryArgs>;

/** DE: a choice with reject on the first layer and per-vendor rows in settings. Card, start. */
export const GermanyChoice: Story = {
	args: { place: 'DE' },
	name: 'Germany choice · Card start',
};

/** US-CA: a notice with the right link, its status and the GPC status line. Banner, bottom, flush. */
export const CaliforniaNotice: Story = {
	args: { gpc: true, place: 'US-CA' },
	name: 'California notice · Banner bottom (flush)',
};

/** GB: a choice for marketing; measurement objectable from the persistent settings link. Drawer, end. */
export const UnitedKingdom: Story = {
	args: { place: 'GB' },
	name: 'United Kingdom · Drawer end',
};

/** GB with an objection and no first layer: only the settings link shows. */
export const UnitedKingdomObjection: Story = {
	args: { place: 'GB-objection' },
	name: 'United Kingdom objection · settings link only',
};

/** GB with every choice on the first layer. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	args: { place: 'GB-first-layer' },
	name: 'United Kingdom first layer · Banner top',
};

/** A 13–15 year old: the guardian step needs a parent or guardian. Drawer, bottom, flush. */
export const JointConsent: Story = {
	args: { place: 'joint' },
	name: 'Joint consent · Drawer bottom (flush)',
};

/** DE with a project config that centres a Card, which always blocks the page. */
export const CentredCard: Story = {
	args: {
		place: 'DE',
		presentation: {
			container: { position: 'center', type: 'card' },
			edgeStyle: 'inset',
		},
	},
	name: 'Germany choice · Card centre (blocking)',
};

/** DE with Customize pressed: the settings rows and footer open in place. Card, start. */
export const CustomizeOpen: Story = {
	args: { place: 'DE' },
	name: 'Customize open · Card start',
	play: sessionCustomizeOpen,
};

/** DE after the first layer's choice: the Privacy Choices dialog from the trigger. */
export const PrivacyChoicesDialogOpen: Story = {
	args: { place: 'DE' },
	name: 'Privacy Choices dialog open',
	play: sessionDialogOpen,
};
