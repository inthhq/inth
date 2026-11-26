/**
 * What the category group's markup ({@link CategoryGroupView}) draws:
 * one model per row and vendor line. Contract 1 builds them from the
 * kernel (`category-group.svelte`); contract 2 from the envelope
 * (`envelopePanel`), so both draw the same DOM, classes and test ids.
 */
import type { VendorTableCopy } from '@inth/sdk/surface-state';

import type { SessionControlParams } from '../../session-binding';

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	readonly text: string;
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}

/** One vendor line of the group's table. */
export interface VendorRowModel {
	/** Its key in element and test ids. */
	readonly id: string;
	readonly name: RowText;
	/** The purpose column, cut off with its full text on hover. */
	readonly description?: string;
	readonly descriptionLang?: string;
	readonly privacyPolicyUrl?: string;
	readonly checked: boolean;
	/** A line with no switch at all. */
	readonly toggleable: boolean;
	/** A switch that shows but cannot change (contract 2: a guardian step). */
	readonly disabled?: boolean;
	/** Extra attributes for the switch (contract 2: its control). */
	readonly switchAttributes?: Readonly<Record<string, string | undefined>>;
	/** Binds the switch to its envelope control for the render check (contract 2). */
	readonly switchControl?: SessionControlParams;
	readonly onToggle: (on: boolean) => void;
}

/** One category row of the group. */
export interface CategoryRowModel {
	/** Its key in element ids, test ids and `data-category`. */
	readonly key: string;
	readonly title: RowText;
	/** The title as plain text, for the vendor table's words. */
	readonly titleText: string;
	readonly description?: RowText | null;
	/** A note under the description (contract 2: why a row is locked). */
	readonly note?: RowText | null;
	/** Shows "Always on" instead of a switch. */
	readonly alwaysOn: boolean;
	readonly checked: boolean;
	readonly disabled?: boolean;
	readonly switchAttributes?: Readonly<Record<string, string | undefined>>;
	readonly switchControl?: SessionControlParams;
	readonly vendors: readonly VendorRowModel[];
	readonly onToggle: (on: boolean) => void;
}

/** The words the group shows besides its rows'. */
export interface CategoryGroupCopy {
	readonly alwaysOn: string;
	readonly vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => Omit<VendorTableCopy, 'close'>;
}

/** Surfaces that render the category group, by their test-id prefix. */
export type CategoryGroupSurface = 'consent-banner' | 'consent-dialog';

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

/** The opener key for a category's vendor trigger, where focus returns (NEST-04). */
export const vendorOpenerKey = (category: string): string =>
	`vendors:${category}`;

/**
 * `lang` and `dir` for text in another language than the surface, and
 * nothing for text in its language: an absent `dir` must not render as
 * `dir=""`, which would change contract 1's DOM.
 */
export const textAttributes = function textAttributes(text: {
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}): { lang?: string; dir?: 'ltr' | 'rtl' } {
	const attributes: { lang?: string; dir?: 'ltr' | 'rtl' } = {};
	if (text.lang !== undefined) {
		attributes.lang = text.lang;
	}
	if (text.dir !== undefined) {
		attributes.dir = text.dir;
	}
	return attributes;
};
