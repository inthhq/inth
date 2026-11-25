import type { Meta, StoryObj } from '@analogjs/storybook-angular';
import { ConsentBanner, provideConsentSession } from '@inth/angular';
import type { AngularConsentSession } from '@inth/angular';
import { ConsentDialog } from '@inth/angular/consent-dialog';
import { ConsentDialogTrigger } from '@inth/angular/consent-dialog-trigger';
import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';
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
}

/** A started session on mocked v2 routes, as React's story starts one. */
const startSession = async function startSession({
	place,
	gpc = false,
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
		transport: createMockV2Transport(place),
	});
	await session.start();
	return session as unknown as AngularConsentSession;
};

/** The stock components from a contract-2 envelope, on mocked v2 routes. */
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

/** DE: a choice with reject on the first layer and per-vendor rows in settings. */
export const GermanyChoice: Story = { args: { place: 'DE' } };

/** US-CA: a notice with the right link, its status and the GPC status line. */
export const CaliforniaNotice: Story = { args: { gpc: true, place: 'US-CA' } };

/** GB: a choice for marketing; measurement objectable from the persistent settings link. */
export const UnitedKingdom: Story = { args: { place: 'GB' } };

/** A 13–15 year old: the guardian step needs a parent or guardian. */
export const JointConsent: Story = { args: { place: 'joint' } };

/** DE with Customize pressed: the settings rows and footer open in place. */
export const CustomizeOpen: Story = {
	args: { place: 'DE' },
	play: sessionCustomizeOpen,
};

/** DE after the first layer's choice: the Privacy Choices dialog from the trigger. */
export const PrivacyChoicesDialogOpen: Story = {
	args: { place: 'DE' },
	play: sessionDialogOpen,
};
