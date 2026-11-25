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
import type { ConsentSession } from '@inth/sdk-core/session';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';

import { ConsentSessionProvider } from '../../../packages/sdk/react/src/headless';
import {
	ConsentBanner,
	ConsentDialog,
	ConsentDialogTrigger,
} from '../../../packages/sdk/react/src/index';
import {
	editableConsentOptions,
	StorybookConsentProvider,
} from './storybook-consent-fixtures';

/**
 * The stock components from a contract-2 envelope, on mocked v2 routes.
 * The project config's presentation lays the banner out (each place has
 * its own; `presentation` replaces it), and every word is the pack's.
 */
const SessionStory = ({
	place,
	gpc = false,
	presentation,
}: {
	place: V2Place;
	gpc?: boolean;
	presentation?: V2Presentation;
}) => {
	const [session, setSession] = useState<ConsentSession | null>(null);
	useEffect(() => {
		const created = createConsentSession({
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
		const begin = async () => {
			await created.start();
			setSession(created);
		};
		void begin();
	}, [place, gpc, presentation]);
	if (!session) {
		return null;
	}
	return (
		<StorybookConsentProvider options={editableConsentOptions}>
			<ConsentSessionProvider session={session}>
				<ConsentBanner />
				<ConsentDialog />
				<ConsentDialogTrigger />
			</ConsentSessionProvider>
		</StorybookConsentProvider>
	);
};

const meta = {
	component: SessionStory,
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - REACT/Core/Consent Session (contract 2)',
} satisfies Meta<typeof SessionStory>;

export default meta;

type Story = StoryObj<typeof meta>;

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

/**
 * GB with only an objectable use: no first layer, so no banner; the
 * persistent settings link opens settings. The project config's Card at
 * the end would lay a banner out.
 */
export const UnitedKingdomObjection: Story = {
	args: { place: 'GB-objection' },
	name: 'United Kingdom objection · settings link only',
};

/** GB with the objection on the first layer, as a switch on the banner. Banner, top. */
export const UnitedKingdomFirstLayer: Story = {
	args: { place: 'GB-first-layer' },
	name: 'United Kingdom first-layer objection · Banner top',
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
