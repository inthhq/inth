import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';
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

/** The stock components from a contract-2 envelope, on mocked v2 routes. */
const SessionStory = ({
	place,
	gpc = false,
}: {
	place: V2Place;
	gpc?: boolean;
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
			transport: createMockV2Transport(place),
		});
		const begin = async () => {
			await created.start();
			setSession(created);
		};
		void begin();
	}, [place, gpc]);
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
