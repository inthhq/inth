// Promise chains, not async functions.
/* oxlint-disable promise/prefer-await-to-then */
/**
 * Loads the consent UI's presentation and dialog parts on demand in ES
 * module builds. `rslib.config.ts` swaps in `./load-static.ts` for
 * `inth.session.js` and `inth.testing.js`.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentContainer } from '@inth/sdk-core';

import type * as dialog from '../dialog/dialog';
import type * as card from '../prompt/card';
import type * as panel from '../prompt/panel';

/** What a container chunk exports. */
export type PresentationModule = typeof card;

/** Load the prompt presentation for a container type. */
export const importPresentation = (
	type: ConsentContainer['type'],
	_nonce?: string
): Promise<PresentationModule> => {
	if (type === 'banner') {
		return import('../prompt/strip');
	}
	if (type === 'pill') {
		return import('../prompt/pill');
	}
	if (type === 'drawer') {
		return import('../prompt/drawer');
	}
	return import('../prompt/card');
};

/** Load the options the prompt shows in place. */
export const importPanel = (_nonce?: string): Promise<typeof panel> =>
	import('../prompt/panel');

/** Load the "Your Privacy Choices" dialog parts. */
export const importDialog = (_nonce?: string): Promise<typeof dialog> =>
	import('../dialog/dialog');
