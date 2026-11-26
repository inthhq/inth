/**
 * What the rights row's markup (`rights-row-view.svelte`) draws. Contract
 * 1's sale row builds it from the kernel (`rights-row.svelte`); contract 2
 * one row per right from the envelope (`envelopePanel`), so both draw the
 * same DOM, classes and test ids.
 */

/** Surfaces that render the rights row, by their test-id prefix. */
export type RightsRowSurface = 'consent-banner' | 'consent-dialog';

/** Text the row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RightsRowText {
	readonly text: string;
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}

/** The row's test ids: the contract-1 sale row's, or one right's under contract 2. */
export interface RightsRowTestIds {
	readonly row: string;
	readonly protect: string;
	readonly allow: string;
	readonly confirm: string;
	readonly confirmAllow: string;
	readonly confirmCancel: string;
}

/**
 * The test ids of the row for `right` on `surface`: contract 1's sale row
 * keeps its fixed `sale` ids, spelled out so each one matches
 * `internals/conformance/src/contract/test-ids.ts`.
 */
export const rightsRowTestIds = function rightsRowTestIds(
	surface: RightsRowSurface,
	right: string
): RightsRowTestIds {
	return {
		allow: `${surface}-right-option-${right}-allow`,
		confirm: `${surface}-confirm`,
		confirmAllow: `${surface}-confirm-allow`,
		confirmCancel: `${surface}-confirm-cancel`,
		protect: `${surface}-right-option-${right}-protect`,
		row: `${surface}-rights-row-${right}`,
	};
};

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
