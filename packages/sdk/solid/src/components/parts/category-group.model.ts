/**
 * The inputs the Privacy Choices category group and rights row draw from.
 * The session parts fill them from the envelope (`envelopePanel`), so the
 * rows carry React's DOM, classes and test ids.
 */
import type { VendorTableCopy } from '@inth/sdk/surface-state';

export {
	rightsRowTestIds,
	type RightsRowTestIds,
} from '@inth/sdk/ui/utils/surface-parts';

/**
 * Text a row shows, with `lang` and `dir` when it is in another language
 * than the surface.
 */
export interface RowText {
	text: string;
	lang?: string | undefined;
	dir?: 'ltr' | 'rtl' | undefined;
}

/** Attributes a switch or row carries for its envelope control. */
export type ControlAttrs = Readonly<Record<string, string | undefined>>;

/** One vendor line of the category group's table. */
export interface VendorRowModel {
	/** Its key in element and test ids. */
	id: string;
	name: RowText;
	/** The purpose column, cut off with its full text on hover. */
	description?: string | undefined;
	descriptionLang?: string | undefined;
	privacyPolicyUrl?: string | undefined;
	checked: boolean;
	/** A line with no switch at all. */
	toggleable: boolean;
	/** A switch that shows but cannot change (a guardian step). */
	disabled?: boolean | undefined;
	/** The envelope control the switch binds to for the render check. */
	control?: string | undefined;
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
	/** A note under the description: why a row is locked. */
	note?: RowText | null;
	/** Shows "Always on" instead of a switch. */
	alwaysOn: boolean;
	checked: boolean;
	disabled?: boolean | undefined;
	/** The envelope control the switch binds to for the render check. */
	control?: string | undefined;
	/**
	 * The switch also delivers its objection route once visible, as a
	 * first-layer objection does.
	 */
	carries?: boolean;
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
 * - `'sheet'`: the same row opens a phone sheet (EU phone).
 * - `'inline'`: the table always shows (inside that sheet).
 * - `'none'`: no vendors.
 */
export type VendorMode = 'accordion' | 'sheet' | 'inline' | 'none';

/** Surfaces that render the group and the rights row, by their test-id prefix. */
export type PartSurface = 'consent-banner' | 'consent-dialog';

/**
 * The group's test ids on each surface, spelled out so each one matches
 * `internals/conformance/src/contract/test-ids.ts`. A switch's id is its
 * prefix plus the category; a vendor switch's, the prefix plus
 * `<category>-<vendor id>`.
 */
export const GROUP_TEST_IDS = {
	'consent-banner': {
		group: 'consent-banner-category-group',
		stale: 'consent-banner-stale',
		switchPrefix: 'consent-banner-category-switch-',
		vendorSwitchPrefix: 'consent-banner-vendor-switch-',
		vendorTablePrefix: 'consent-banner-vendor-table-',
		vendorTriggerPrefix: 'consent-banner-vendor-trigger-',
	},
	'consent-dialog': {
		group: 'consent-dialog-category-group',
		stale: 'consent-dialog-stale',
		switchPrefix: 'consent-dialog-category-switch-',
		vendorSwitchPrefix: 'consent-dialog-vendor-switch-',
		vendorTablePrefix: 'consent-dialog-vendor-table-',
		vendorTriggerPrefix: 'consent-dialog-vendor-trigger-',
	},
} as const satisfies Record<PartSurface, Record<string, string>>;
