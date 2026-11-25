import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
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

/** The page under the prompt, as the contract-1 container stories have it. */
const DemoPage = () => (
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
		<p>
			<a href="#catalogue">Catalogue</a> · <a href="#guides">Field guides</a>
		</p>
	</main>
);

/**
 * A contract-2 envelope in each container the contract-1 container stories
 * show (`Consent Banner`'s `Card start · EU` and the rest), so the two
 * contracts can be compared side by side: the same primitives, the pack's
 * words.
 */
const LayoutStory = ({
	place,
	presentation,
}: {
	place: V2Place;
	presentation: V2Presentation;
}) => {
	const [session, setSession] = useState<ConsentSession | null>(null);
	useEffect(() => {
		const created = createConsentSession({
			contract: 2,
			cookie: null,
			indexedDB: null,
			locks: null,
			readGpc: () => false,
			setTimer: null,
			storage: null,
			transport: createMockV2Transport(place, Date.now, { presentation }),
		});
		const begin = async () => {
			await created.start();
			setSession(created);
		};
		void begin();
	}, [place, presentation]);
	if (!session) {
		return null;
	}
	return (
		<StorybookConsentProvider
			options={{
				...editableConsentOptions,
				legalLinks: {
					cookiePolicy: { href: '#cookies' },
					privacyPolicy: { href: '#privacy' },
				},
			}}
		>
			<ConsentSessionProvider session={session}>
				<DemoPage />
				<ConsentBanner />
				<ConsentDialog />
				{/* Where focus returns after a choice, as on a real page. */}
				<ConsentDialogTrigger />
			</ConsentSessionProvider>
		</StorybookConsentProvider>
	);
};

const meta = {
	component: LayoutStory,
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - REACT/Core/Consent Session layouts (contract 2)',
} satisfies Meta<typeof LayoutStory>;

export default meta;

type Story = StoryObj<typeof meta>;

const layout = (
	place: V2Place,
	container: V2Presentation['container'],
	edgeStyle: V2Presentation['edgeStyle'] = 'inset',
	close = false
): Story => ({
	args: { place, presentation: { close, container, edgeStyle } },
});

/** DE, a choice: Card, start (contract 1: `Card start · EU`). */
export const CardStartEu = layout('DE', { position: 'start', type: 'card' });
/** DE, a choice: Card, end. */
export const CardEndEu = layout('DE', { position: 'end', type: 'card' });
/** DE, a choice: Banner, bottom. */
export const BannerBottomEu = layout('DE', { edge: 'bottom', type: 'banner' });
/** DE, a choice: Drawer, end; its options show from the start. */
export const DrawerEndEu = layout('DE', { side: 'end', type: 'drawer' });
/** GB, a choice for marketing with an objectable use: Card, start. */
export const CardStartUk = layout('GB', { position: 'start', type: 'card' });
/** GB: Drawer, end. */
export const DrawerEndUk = layout('GB', { side: 'end', type: 'drawer' });
/** US-CA, a notice with its opt-out right: Card, start (contract 1: `Card start · US notice`). */
export const CardStartUsNotice = layout('US-CA', {
	position: 'start',
	type: 'card',
});
/** US-CA: Card, end. */
export const CardEndUsNotice = layout('US-CA', {
	position: 'end',
	type: 'card',
});
/** US-CA: Banner, bottom. */
export const BannerBottomUsNotice = layout('US-CA', {
	edge: 'bottom',
	type: 'banner',
});
/** US-CA: Drawer, end; the rights row shows from the start, with OK. */
export const DrawerEndUsNotice = layout('US-CA', {
	side: 'end',
	type: 'drawer',
});

/*
 * Close is off in every story above: the first layer ends with its
 * decision or acknowledgement. The site's presentation turns it on per
 * place (`close: true`), and the prompt then draws a × in its top corner,
 * named by the pack's `control.close`.
 */

/** DE, a choice with Close: Card, start. */
export const CardStartEuClose = layout(
	'DE',
	{ position: 'start', type: 'card' },
	'inset',
	true
);
/** DE, a choice with Close: Banner, bottom; the × ends the row. */
export const BannerBottomEuClose = layout(
	'DE',
	{ edge: 'bottom', type: 'banner' },
	'inset',
	true
);
/** DE, a choice with Close: Drawer, end. */
export const DrawerEndEuClose = layout(
	'DE',
	{ side: 'end', type: 'drawer' },
	'inset',
	true
);
/** US-CA, a notice with Close: Card, start. */
export const CardStartUsNoticeClose = layout(
	'US-CA',
	{ position: 'start', type: 'card' },
	'inset',
	true
);
/** US-CA, a notice with Close: Banner, bottom, edge to edge. */
export const BannerBottomUsNoticeClose = layout(
	'US-CA',
	{ edge: 'bottom', type: 'banner' },
	'flush',
	true
);
