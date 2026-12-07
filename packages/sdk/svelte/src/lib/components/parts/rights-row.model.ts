/**
 * What the rights row's markup (`rights-row-view.svelte`) draws. Contract
 * 1's sale row builds it from the kernel (`rights-row.svelte`); contract 2
 * one row per right from the envelope (`envelopePanel`), so both draw the
 * same DOM, classes and test ids.
 */

import { rightsRowTestIds } from '@inth/sdk/ui/utils/surface-parts';
import type {
	RightsRowSurface,
	RightsRowTestIds,
} from '@inth/sdk/ui/utils/surface-parts';

export { rightsRowTestIds };
export type { RightsRowSurface, RightsRowTestIds };

/** Text the row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RightsRowText {
	readonly text: string;
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}

/** The row's confirmation: the question opting back in asks, in place. */
export interface RightsRowConfirm {
	readonly open: boolean;
	readonly nudges: number;
	readonly title: string;
	readonly description?: string;
	readonly cancel: string;
	readonly allow: string;
	readonly onCancel: () => void;
	readonly onAllow: () => void | Promise<void>;
}
