/**
 * The inputs the Privacy Choices category group and rights row draw from.
 * Contract 1 fills them from the kernel (`category-group.vue`,
 * `rights-row.vue`); contract 2 from the envelope (`envelopePanel`), so
 * both draw the same DOM, classes and test ids.
 */
import type { VendorTableCopy } from '@inth/sdk/surface-state';

import type { SessionRef } from '../../session-surface';

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	text: string;
	lang?: string;
	dir?: 'ltr' | 'rtl';
}

/** Attributes a contract-2 switch or row carries for its envelope control. */
export type ControlAttrs = Readonly<Record<string, string | undefined>>;

/** One vendor line of the category group's table. */
export interface VendorRowModel {
	/** Its key in element and test ids. */
	id: string;
	name: RowText;
	/** The purpose column, cut off with its full text on hover. */
	description?: string;
	descriptionLang?: string;
	privacyPolicyUrl?: string;
	checked: boolean;
	/** A line with no switch at all. */
	toggleable: boolean;
	/** A switch that shows but cannot change (contract 2: a guardian step). */
	disabled?: boolean;
	/** Contract 2: binds the switch to its control. */
	switchAttrs?: ControlAttrs;
	switchRef?: SessionRef;
	onToggle: (on: boolean) => void;
}

/** One category row of the group. */
export interface CategoryRowModel {
	/** Its key in element ids, test ids and `data-category`. */
	key: string;
	title: RowText;
	/** The title as plain text, for the vendor table's words. */
	titleText: string;
	description?: RowText | null;
	/** A note under the description (contract 2: why a row is locked). */
	note?: RowText | null;
	/** Shows "Always on" instead of a switch. */
	alwaysOn: boolean;
	checked: boolean;
	disabled?: boolean;
	switchAttrs?: ControlAttrs;
	switchRef?: SessionRef;
	vendors: readonly VendorRowModel[];
	onToggle: (on: boolean) => void;
}

/** The words the group shows besides its rows'. */
export interface CategoryGroupCopy {
	alwaysOn: string;
	vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => Omit<VendorTableCopy, 'close'>;
}

/**
 * How a category shows its vendors:
 *
 * - `'accordion'`: a "View N vendors" row that expands the table in place
 *   (desktop, every banner panel, the US preferences sheet).
 * - `'sheet'`: the same row opens a phone sheet (EU phone, NEST-02).
 * - `'inline'`: the table always shows (inside that sheet).
 * - `'none'`: no vendors.
 */
export type VendorMode = 'accordion' | 'sheet' | 'inline' | 'none';

/** Surfaces that render the group and the rights row, by their test-id prefix. */
export type PartSurface = 'consent-banner' | 'consent-dialog';

/** The rights row's test ids: the contract-1 sale row's, or one right's under contract 2. */
export interface RightsRowTestIds {
	row: string;
	protect: string;
	allow: string;
	confirm: string;
	confirmAllow: string;
	confirmCancel: string;
}

/** The test ids of the row for `right` on `surface` (`sale` for contract 1's sale row). */
export const rightsRowTestIds = (
	surface: PartSurface,
	right: string
): RightsRowTestIds => ({
	allow: `${surface}-right-option-${right}-allow`,
	confirm: `${surface}-confirm`,
	confirmAllow: `${surface}-confirm-allow`,
	confirmCancel: `${surface}-confirm-cancel`,
	protect: `${surface}-right-option-${right}-protect`,
	row: `${surface}-rights-row-${right}`,
});

/** The confirmation that opting back in needs, as the rights row shows it. */
export interface RightsRowConfirm {
	open: boolean;
	nudges: number;
	title: string;
	description?: string;
	cancel: string;
	allow: string;
}
