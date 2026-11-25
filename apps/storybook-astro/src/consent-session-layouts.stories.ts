import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
import type { Meta, StoryObj } from '@storybook/html-vite';

import { renderSessionStory, sessionFor } from './session-story';

/**
 * A contract-2 envelope in each container the contract-1 container stories
 * show (`Consent Banner`'s `Card start · EU` and the rest), so the two
 * contracts can be compared side by side: the same primitives, the pack's
 * words. The same stories as React's `Consent Session layouts (contract 2)`.
 */
const meta = {
	parameters: { layout: 'fullscreen' },
	title: 'COMPONENTS - ASTRO/Core/Consent Session layouts (Astro, contract 2)',
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const layout = (
	place: V2Place,
	container: V2Presentation['container'],
	edgeStyle: V2Presentation['edgeStyle'] = 'inset',
	close = false
): Story => ({
	render: () =>
		renderSessionStory(
			sessionFor(place, false, { close, container, edgeStyle }),
			{ page: true }
		),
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
