/**
 * Static presentation and dialog parts for one-file script-tag UI bundles
 * (`inth.session.js`, `inth.testing.js`): `rslib.config.ts` swaps this in
 * for `./load.ts`. Each part still adds only its own stylesheet when it
 * renders.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentContainer } from '@inth/sdk-core';

import * as dialog from '../dialog/dialog';
import * as card from '../prompt/card';
import * as drawer from '../prompt/drawer';
import * as panel from '../prompt/panel';
import * as pill from '../prompt/pill';
import * as banner from '../prompt/strip';
import type { PresentationModule } from './load';

export const importPresentation = (
	type: ConsentContainer['type'],
	_nonce?: string
): Promise<PresentationModule> => {
	if (type === 'banner') {
		return Promise.resolve(banner);
	}
	if (type === 'pill') {
		return Promise.resolve(pill);
	}
	return Promise.resolve(type === 'drawer' ? drawer : card);
};

export const importPanel = (_nonce?: string): Promise<typeof panel> =>
	Promise.resolve(panel);

export const importDialog = (_nonce?: string): Promise<typeof dialog> =>
	Promise.resolve(dialog);
