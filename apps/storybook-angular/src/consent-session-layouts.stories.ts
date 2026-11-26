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
import { createConsentSession } from '@inth/sdk-core/session';

import {
	consentApplication,
	editableConsentOptions,
} from './storybook-consent-fixtures';

interface LayoutStoryArgs {
	place: V2Place;
	presentation: V2Presentation;
}

/** A started session on mocked v2 routes with `presentation` as the project config's. */
const startSession = async function startSession({
	place,
	presentation,
}: LayoutStoryArgs): Promise<AngularConsentSession> {
	const session = createConsentSession({
		contract: 2,
		cookie: null,
		indexedDB: null,
		locks: null,
		readGpc: () => false,
		setTimer: null,
		storage: null,
		transport: createMockV2Transport(place, Date.now, { presentation }),
	});
	await session.start();
	return session as unknown as AngularConsentSession;
};

/**
 * A contract-2 envelope in each container the contract-1 container stories
 * show (`Consent Banner`'s `Card start · EU` and the rest), so the two
 * contracts can be compared side by side: the same primitives, the pack's
 * words. React's `Consent Session layouts (contract 2)` has the same
 * stories, by the same names.
 */
const meta = {
	loaders: [
		async ({ args }) => ({
			session: await startSession(args as LayoutStoryArgs),
		}),
	],
	parameters: { layout: 'fullscreen' },
	render: (args, { loaded }) => {
		const { providers } = consentApplication({
			options: {
				...editableConsentOptions,
				legalLinks: {
					cookiePolicy: { href: '#cookies' },
					privacyPolicy: { href: '#privacy' },
				},
			},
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
			// The page under the prompt, as the contract-1 container stories
			// have it; the trigger is where focus returns after a choice.
			template: `
				<main
					style="font-family: system-ui, sans-serif; line-height: 1.6; margin: 0 auto; max-width: 720px; min-height: 160vh; padding: 48px 24px"
				>
					<h1>Acme Outdoor</h1>
					<p>
						Tents, packs and stoves for every season. Browse the catalogue,
						read the field guides, or find a store near you.
					</p>
					<p>
						<a href="#catalogue">Catalogue</a> ·
						<a href="#guides">Field guides</a>
					</p>
				</main>
				<inth-consent-banner />
				<inth-consent-dialog />
				<inth-consent-dialog-trigger />
			`,
		};
	},
	title: 'COMPONENTS - ANGULAR/Core/Consent Session layouts (contract 2)',
} satisfies Meta<LayoutStoryArgs>;

export default meta;

type Story = StoryObj<LayoutStoryArgs>;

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
