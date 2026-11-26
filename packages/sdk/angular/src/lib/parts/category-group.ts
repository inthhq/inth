/**
 * The cookie categories as one bordered group with inline descriptions
 * (CAT-01, CAT-06), each with its vendors (CAT-09), on a preference draft.
 * Shared by the prompt's options and the dialog.
 *
 * @packageDocumentation
 */

import { NgTemplateOutlet } from '@angular/common';
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	Directive,
	ElementRef,
	inject,
	input,
	output,
	signal,
	untracked,
} from '@angular/core';
import type { Signal } from '@angular/core';
import {
	applyDialogCategories,
	planCategorySwitch,
	planVendorSwitch,
	vendorsListedUnder,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	CategorySwitchPlan,
	ResolvedVendor,
	SaveUISource,
} from '@inth/sdk/engine';
import type { VendorTableCopy } from '@inth/sdk/surface-state';
import {
	consentTypes,
	resolveAdvertisingRowCopy,
	resolveCategoryTitle,
	resolvePrivacyChoicesCopy,
	resolveSwitchAnnouncement,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import {
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import type { AllThemeKeys } from '@inth/sdk/ui/theme';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentManager } from '../core/consent-manager';
import { ConsentTheme } from '../core/consent-theme';
import { resolveNoStyle } from '../core/no-style-scope';
import { SessionBinding } from '../shared/session-binding';
import { ChevronIcon } from './chevron-icon';
import { ChoiceSwitch } from './choice-switch';
import { ExternalIcon } from './external-icon';
import { injectSurfaceSession } from './inject-surface-session';
import { bool, cx, slotPart } from './part-class-names.model';
import { SurfaceDraft } from './surface-draft';

/** Surfaces that render the category group, by their test-id prefix. */
export type CategoryGroupSurface = 'consent-banner' | 'consent-dialog';

/**
 * The group's test ids on each surface, spelled out so each one matches
 * `internals/conformance/src/contract/test-ids.ts`. A switch's id is the
 * prefix plus its category; a vendor switch's, the prefix plus
 * `<category>-<vendor id>`.
 */
const GROUP_TEST_IDS = {
	'consent-banner': {
		group: 'consent-banner-category-group',
		switchPrefix: 'consent-banner-category-switch-',
		vendorSwitchPrefix: 'consent-banner-vendor-switch-',
		vendorTablePrefix: 'consent-banner-vendor-table-',
		vendorTriggerPrefix: 'consent-banner-vendor-trigger-',
	},
	'consent-dialog': {
		group: 'consent-dialog-category-group',
		switchPrefix: 'consent-dialog-category-switch-',
		vendorSwitchPrefix: 'consent-dialog-vendor-switch-',
		vendorTablePrefix: 'consent-dialog-vendor-table-',
		vendorTriggerPrefix: 'consent-dialog-vendor-trigger-',
	},
} as const satisfies Record<CategoryGroupSurface, Record<string, string>>;

type GroupTestIds = (typeof GROUP_TEST_IDS)[CategoryGroupSurface];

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

/** A category's vendor trigger asked for its phone sheet. */
export interface OpenVendorsRequest {
	/** The category's key: its name under contract 1, its `PanelCategory.key` under contract 2. */
	readonly category: string;
	/** Where focus returns when the sheet closes (NEST-04). */
	readonly opener: string;
}

const NO_CATEGORIES: readonly AllConsentNames[] = [];

/**
 * Whether a click on a row's text should toggle its switch (CAT-10): not
 * on a link or control, nor while the visitor selected text.
 */
const isToggleClick = function isToggleClick(event: MouseEvent): boolean {
	const target = event.target as Element | null;
	if (target?.closest('a, button, input')) {
		return false;
	}
	const current = event.currentTarget as Element | null;
	const selection = current?.ownerDocument.getSelection();
	return !selection || selection.isCollapsed;
};

/** The opener key for a category's vendor trigger, where focus returns (NEST-04). */
export const vendorOpenerKey = (category: string): string =>
	`vendors:${category}`;

/** Text a row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RowText {
	readonly text: string;
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}

/** One vendor line of the category group's table. */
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
	/** Contract 2: the envelope control the switch is bound to. */
	readonly control?: string;
	readonly onToggle: (on: boolean) => void;
}

/** One category row of the category group. */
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
	/** Contract 2: the envelope control the switch is bound to. */
	readonly control?: string;
	/** Contract 2: the notice the switch carries once visible (a first-layer objection). */
	readonly carrier?: CarrierId;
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

/**
 * A category's vendors as a boxed table (CAT-09): one 40px line each, the
 * purpose cut off with its full text on hover, a privacy policy link named
 * for the vendor (CAT-07), and a small switch that is never disabled
 * (CAT-03). The host is the table's element.
 *
 * ARIA table roles keep the table's semantics; it lays out as a CSS grid
 * of 40px lines, which some engines drop from a restyled `<table>`.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.aria-label]': 'copy().table',
		'[attr.class]': 'part().className',
		'[attr.data-testid]': 'testIds().vendorTablePrefix + category()',
		'[attr.style]': 'part().style',
		role: 'table',
	},
	imports: [ChoiceSwitch, ExternalIcon, SessionBinding],
	selector: 'div[inth-vendor-table]',
	template: `<div
			[attr.class]="cx(styles.vendorHead)"
			role="row"
		>
			<span role="columnheader">{{ copy().vendorColumn }}</span>
			<span role="columnheader">{{ copy().purposeColumn }}</span>
			<span role="columnheader"
				><span [attr.class]="cx(styles.visuallyHidden)">{{
					copy().policyColumn
				}}</span></span
			>
			<span role="columnheader"
				><span [attr.class]="cx(styles.visuallyHidden)">{{
					copy().switchColumn
				}}</span></span
			>
		</div>
		@for (vendor of vendors(); track vendor.id) {
			<div
				[attr.class]="cx(styles.vendorRow)"
				role="row"
				[attr.data-row-toggle]="pressable(vendor) ? '' : null"
				(click)="rowClick($event, vendor)"
			>
				<span
					[attr.class]="cx(styles.vendorName)"
					role="cell"
					[attr.id]="nameId(vendor)"
					[attr.lang]="vendor.name.lang ?? null"
					[attr.dir]="vendor.name.dir ?? null"
					>{{ vendor.name.text }}</span
				>
				<span
					[attr.class]="cx(styles.vendorPurpose)"
					role="cell"
					[attr.id]="nameId(vendor) + '-purpose'"
					[attr.title]="vendor.description ?? null"
					[attr.lang]="vendor.descriptionLang ?? null"
					>{{ vendor.description }}</span
				>
				<span role="cell">
					@if (vendor.privacyPolicyUrl) {
						<a
							[attr.class]="cx(styles.vendorLink)"
							[attr.href]="vendor.privacyPolicyUrl"
							target="_blank"
							rel="noopener noreferrer"
							[attr.aria-label]="copy().policyLink(vendor.name.text)"
						>
							<svg inth-external-glyph></svg>
						</a>
					}
				</span>
				<span role="cell">
					@if (vendor.toggleable) {
						<button
							inth-choice-switch
							[checked]="vendor.checked"
							[disabled]="vendor.disabled === true"
							[size]="'small'"
							[attr.aria-labelledby]="nameId(vendor)"
							[attr.aria-describedby]="
								vendor.description ? nameId(vendor) + '-purpose' : null
							"
							[attr.data-inth-control]="vendor.control ?? null"
							[attr.data-testid]="
								testIds().vendorSwitchPrefix + category() + '-' + vendor.id
							"
							[inthSessionBind]="vendor.control"
							(checkedChange)="vendor.onToggle($event)"
						></button>
					}
				</span>
			</div>
		}`,
})
export class VendorTable {
	readonly #theme = inject(ConsentTheme);

	readonly category = input.required<string>();
	readonly categoryTitle = input.required<string>();
	readonly idPrefix = input.required<string>();
	readonly vendors = input.required<readonly VendorRowModel[]>();
	readonly groupCopy = input.required<CategoryGroupCopy>();
	readonly testIds = input.required<GroupTestIds>();
	readonly slot = input<AllThemeKeys | undefined>(undefined);
	readonly noStyle = input<boolean | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	readonly #noStyle = resolveNoStyle(this.noStyle);

	/** @internal */
	protected readonly copy = computed(() =>
		this.groupCopy().vendors({
			category: this.categoryTitle(),
			count: this.vendors().length,
			onCount: 0,
			open: true,
		})
	);
	/** @internal */
	protected readonly part = computed(() =>
		slotPart(
			this.slot(),
			this.#theme.theme(),
			this.#noStyle(),
			styles.vendorTable
		)
	);

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/** @internal */
	protected nameId(vendor: VendorRowModel): string {
		return `${this.idPrefix()}-vendor-${this.category()}-${vendor.id}`;
	}

	/** @internal */
	protected pressable(vendor: VendorRowModel): boolean {
		return vendor.toggleable && vendor.disabled !== true;
	}

	/**
	 * A pointer shortcut like a label's; the switch stays the only keyboard
	 * and focus target (CAT-10).
	 *
	 * @internal
	 */
	protected rowClick(event: MouseEvent, vendor: VendorRowModel): void {
		if (this.pressable(vendor) && isToggleClick(event)) {
			vendor.onToggle(!vendor.checked);
		}
	}
}

/**
 * The read-only US advertising row: it follows the sale choice (LAW-05,
 * CAT-08). The host is the row's category element, so it takes the group's
 * row dividers.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.class]': 'cx(styles.category)',
		'[attr.data-testid]': 'testId() ?? null',
		'data-category': 'advertising',
	},
	selector: 'div[inth-advertising-row]',
	template: `<div [attr.class]="cx(styles.categoryRow)">
		<div [attr.class]="cx(styles.categoryText)">
			<span
				[attr.class]="cx(styles.categoryName)"
				[attr.id]="idPrefix() + '-advertising'"
				>{{ copy().title }}</span
			>
			<span
				[attr.class]="cx(styles.categoryDescription)"
				[attr.id]="idPrefix() + '-advertising-description'"
				>{{ copy().description }}</span
			>
		</div>
		<span
			[attr.class]="cx(styles.categoryState)"
			[attr.aria-describedby]="idPrefix() + '-advertising-description'"
			>{{ copy().state }}</span
		>
	</div>`,
})
export class AdvertisingRow {
	readonly #consent = inject(ConsentManager);

	readonly on = input.required<boolean>();
	readonly idPrefix = input.required<string>();
	readonly testId = input<'consent-dialog-advertising-row' | undefined>(
		undefined
	);
	readonly noStyle = input<boolean | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	readonly #noStyle = resolveNoStyle(this.noStyle);

	/** @internal */
	protected readonly copy = computed(() =>
		resolveAdvertisingRowCopy(this.#consent.copy(), this.on())
	);

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}
}

/** One category row as the template draws it. */
interface CategoryRowView {
	readonly model: CategoryRowModel;
	readonly key: string;
	readonly nameId: string;
	readonly descriptionId: string;
	readonly noteId: string;
	readonly describedBy: string | null;
	/** The description and the note, each with its element id. */
	readonly texts: readonly (RowText & { readonly id: string })[];
	readonly pressable: boolean;
	readonly listed: readonly VendorRowModel[];
	readonly open: boolean;
	readonly tablePanelId: string;
	readonly trigger: Omit<VendorTableCopy, 'close'>;
	readonly showTrigger: boolean;
}

/**
 * The category group's markup (CAT-01..10): one row per category, its
 * name and description inline and a switch named by both (SR-06), or
 * "Always on"; under it the vendor trigger and table. Contract 1 feeds it
 * from the kernel ({@link CategoryGroup}); contract 2 from the envelope
 * (`envelopePanel`, `SessionCategoryGroup`), so both draw the same DOM.
 */
const CATEGORY_GROUP_TEMPLATE = `@for (row of viewRows(); track row.key) {
		<div
			[attr.class]="cx(styles.category)"
			[attr.data-category]="row.key"
		>
			<div
				[attr.class]="cx(styles.categoryRow)"
				[attr.data-row-toggle]="row.pressable ? '' : null"
				(click)="rowClick($event, row)"
			>
				<div [attr.class]="cx(styles.categoryText)">
					<span
						[attr.class]="cx(styles.categoryName)"
						[attr.id]="row.nameId"
						[attr.lang]="row.model.title.lang ?? null"
						[attr.dir]="row.model.title.dir ?? null"
						>{{ row.model.title.text }}</span
					>
					<!-- The description, then contract 2's note (why a row is locked). -->
					@for (text of row.texts; track text.id) {
						<span
							[attr.class]="cx(styles.categoryDescription)"
							[attr.id]="text.id"
							[attr.lang]="text.lang ?? null"
							[attr.dir]="text.dir ?? null"
							>{{ text.text }}</span
						>
					}
				</div>
				@if (row.model.alwaysOn) {
					<span [attr.class]="cx(styles.categoryState)">{{
						groupCopy().alwaysOn
					}}</span>
				} @else {
					<button
						inth-choice-switch
						[checked]="row.model.checked"
						[disabled]="row.model.disabled === true"
						[attr.aria-labelledby]="row.nameId"
						[attr.aria-describedby]="row.describedBy"
						[attr.data-inth-carrier]="row.model.carrier ?? null"
						[attr.data-inth-control]="row.model.control ?? null"
						[attr.data-testid]="testIds().switchPrefix + row.key"
						[inthSessionBind]="row.model.control"
						[inthSessionCarrier]="row.model.carrier"
						(checkedChange)="row.model.onToggle($event)"
					></button>
				}
			</div>
			@if (row.showTrigger) {
				<button
					type="button"
					[attr.class]="cx(styles.vendorTrigger)"
					[attr.aria-expanded]="
						vendorMode() === 'accordion' ? bool(row.open) : null
					"
					[attr.aria-controls]="
						vendorMode() === 'accordion' ? row.tablePanelId : null
					"
					[attr.aria-haspopup]="vendorMode() === 'sheet' ? 'dialog' : null"
					[attr.data-opener]="openerKey(row.key)"
					[attr.data-testid]="testIds().vendorTriggerPrefix + row.key"
					(click)="triggerClick(row)"
				>
					<!-- The name starts with the visible text (CAT-05). -->
					<span
						>{{ row.trigger.trigger
						}}<span [attr.class]="cx(styles.visuallyHidden)">{{
							' ' + row.trigger.triggerSuffix
						}}</span></span
					>
					<span [attr.class]="cx(styles.vendorMeta)"
						>{{ row.trigger.onCount
						}}<span
							[attr.class]="cx(styles.chevron)"
							[attr.data-direction]="
								vendorMode() === 'sheet' ? 'end' : 'down'
							"
							><svg
								inth-chevron-glyph
								[direction]="vendorMode() === 'sheet' ? 'end' : 'down'"
							></svg></span
					></span>
				</button>
			}
			@if (vendorMode() === 'accordion' && row.listed.length > 0) {
				<div
					[attr.class]="cx(styles.disclosure)"
					[attr.id]="row.tablePanelId"
					[attr.data-open]="bool(row.open)"
					[attr.inert]="row.open ? null : ''"
				>
					<div [attr.class]="cx(styles.disclosureInner)">
						<ng-container
							[ngTemplateOutlet]="table"
							[ngTemplateOutletContext]="{ $implicit: row }"
						/>
					</div>
				</div>
			}
			@if (vendorMode() === 'inline' && row.listed.length > 0) {
				<ng-container
					[ngTemplateOutlet]="table"
					[ngTemplateOutletContext]="{ $implicit: row }"
				/>
			}
		</div>
	}
	<ng-content />
	<ng-template
		#table
		let-row
	>
		<div
			inth-vendor-table
			[category]="row.key"
			[categoryTitle]="row.model.titleText"
			[idPrefix]="idPrefix()"
			[vendors]="row.listed"
			[groupCopy]="groupCopy()"
			[testIds]="testIds()"
			[slot]="vendorTableSlot()"
		></div>
	</ng-template>`;

const CATEGORY_GROUP_HOST = {
	'[attr.class]': 'groupPart().className',
	'[attr.data-testid]': 'testIds().group',
	'[attr.style]': 'groupPart().style',
};

const CATEGORY_GROUP_IMPORTS = [
	ChevronIcon,
	ChoiceSwitch,
	NgTemplateOutlet,
	SessionBinding,
	VendorTable,
];

/**
 * What both category groups share: the rows' markup, the vendor
 * disclosures and their reveal. A subclass gives the rows
 * ({@link CategoryGroupBase.rowModels}) and their words
 * ({@link CategoryGroupBase.groupCopy}). The host is the group's element.
 *
 * @internal
 */
@Directive()
export abstract class CategoryGroupBase {
	readonly #theme = inject(ConsentTheme);
	readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

	/**
	 * Prefix for the rows' element ids, one per layer, so a switch's
	 * `aria-labelledby` never resolves into another layer (SR-05).
	 */
	readonly idPrefix = input.required<string>();
	readonly vendorMode = input<VendorMode>('accordion', { alias: 'vendors' });
	/** The theme slot that styles the group. */
	readonly slot = input<AllThemeKeys | undefined>(undefined);
	/** The theme slot that styles each vendor table. */
	readonly vendorTableSlot = input<AllThemeKeys | undefined>(undefined);
	readonly noStyle = input<boolean | undefined>(undefined);
	/** A category's vendor trigger asked for its sheet, for `vendors: 'sheet'`. */
	readonly openVendors = output<OpenVendorsRequest>();

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly bool = bool;
	/** @internal */
	protected readonly openerKey = vendorOpenerKey;

	readonly #noStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly surfaceSession = injectSurfaceSession();
	readonly #openVendors = signal<Partial<Record<string, boolean>>>({});
	/** The category whose table just opened, to reveal once it renders. */
	readonly #revealing = signal<string | null>(null);
	#cancelReveal: (() => void) | undefined;

	/** The surface the group renders on, as its test ids name it. */
	protected abstract readonly surfaceName: Signal<CategoryGroupSurface>;
	/** The rows to draw. */
	protected abstract readonly rowModels: Signal<readonly CategoryRowModel[]>;
	/** The group's own words. @internal */
	protected abstract readonly groupCopy: Signal<CategoryGroupCopy>;

	/** @internal */
	protected readonly testIds = computed(
		() => GROUP_TEST_IDS[this.surfaceName()]
	);
	/** @internal */
	protected readonly groupPart = computed(() =>
		slotPart(
			this.slot(),
			this.#theme.theme(),
			this.#noStyle(),
			expandStyles.group
		)
	);

	/** @internal */
	protected readonly viewRows = computed((): CategoryRowView[] => {
		const open = this.#openVendors();
		const mode = this.vendorMode();
		const copy = this.groupCopy();
		const prefix = this.idPrefix();
		return this.rowModels().map((model) => {
			const { key } = model;
			const nameId = `${prefix}-category-${key}`;
			const descriptionId = `${nameId}-description`;
			const noteId = `${nameId}-note`;
			const listed = mode === 'none' ? [] : model.vendors;
			const isOpen = open[key] === true;
			const describedBy =
				[model.description ? descriptionId : '', model.note ? noteId : '']
					.filter(Boolean)
					.join(' ') || null;
			return {
				describedBy,
				descriptionId,
				key,
				listed,
				model,
				nameId,
				noteId,
				open: isOpen,
				pressable: !model.alwaysOn && model.disabled !== true,
				showTrigger:
					listed.length > 0 && (mode === 'accordion' || mode === 'sheet'),
				tablePanelId: `${prefix}-vendors-${key}`,
				texts: [
					...(model.description
						? [{ ...model.description, id: descriptionId }]
						: []),
					...(model.note ? [{ ...model.note, id: noteId }] : []),
				],
				trigger: copy.vendors({
					category: model.titleText,
					count: listed.length,
					onCount: listed.filter((vendor) => vendor.checked).length,
					open: isOpen,
				}),
			};
		});
	});

	constructor() {
		// Bring an opened vendor table into view without scrolling its trigger
		// out (LAY-05), unless the surface moved on (PERM-16). The reveal is
		// kept in a field, not tied to the effect: clearing `#revealing` runs
		// the effect again, and its cleanup would cancel the reveal it just
		// scheduled. A newer reveal or the group's end cancels it.
		afterRenderEffect(() => {
			const category = this.#revealing();
			if (!category) {
				return;
			}
			untracked(() => {
				this.#revealing.set(null);
				this.#cancelReveal?.();
				const session = this.surfaceSession.session();
				const { token } = session.getState();
				const host = this.#host.nativeElement;
				this.#cancelReveal = scheduleReveal(
					() => {
						this.#cancelReveal = undefined;
						const trigger = host.querySelector<HTMLElement>(
							`[data-opener="${vendorOpenerKey(category)}"]`
						);
						const panel = host.ownerDocument.getElementById(
							`${this.idPrefix()}-vendors-${category}`
						);
						if (trigger && panel) {
							revealDisclosure(trigger, panel);
						}
					},
					{ isCurrent: () => session.isCurrent(token) }
				);
			});
		});
		inject(DestroyRef).onDestroy(() => {
			this.#cancelReveal?.();
			this.#cancelReveal = undefined;
		});
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/**
	 * A pointer shortcut like a label's; the switch stays the only keyboard
	 * and focus target (CAT-10).
	 *
	 * @internal
	 */
	protected rowClick(event: MouseEvent, row: CategoryRowView): void {
		if (row.pressable && isToggleClick(event)) {
			row.model.onToggle(!row.model.checked);
		}
	}

	/** @internal */
	protected triggerClick(row: CategoryRowView): void {
		if (this.vendorMode() === 'sheet') {
			this.openVendors.emit({
				category: row.key,
				opener: vendorOpenerKey(row.key),
			});
			return;
		}
		if (!row.open) {
			this.#revealing.set(row.key);
		}
		this.#openVendors.update((state) => ({ ...state, [row.key]: !row.open }));
	}
}

/**
 * One row per displayed category: its name and one-sentence description
 * inline, and a switch named by both (SR-06). `necessary` shows "Always
 * on". The switches stage into the surface's draft, or apply at once in
 * the US dialog. Content between the tags, such as the advertising row,
 * follows the categories. The host is the group's element.
 *
 * A category's switch gates its vendors (CAT-02): turning it on with no
 * vendor on turns them all on, and turning off its last vendor turns it
 * off. A vendor switch is never disabled: turning one on under an off
 * category turns the category on with only that vendor (CAT-03). Changes
 * the visitor did not press are announced (CAT-04).
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: CATEGORY_GROUP_HOST,
	imports: CATEGORY_GROUP_IMPORTS,
	selector: 'div[inth-category-group]',
	template: CATEGORY_GROUP_TEMPLATE,
})
export class CategoryGroup extends CategoryGroupBase {
	readonly #consent = inject(ConsentManager);
	readonly #draft = inject(SurfaceDraft);

	/** The surface it renders on, which prefixes its test ids. */
	readonly testIdPrefix = input.required<CategoryGroupSurface>();
	/**
	 * Categories to leave out, such as the one that decides sale in the US,
	 * which follows the rights row instead (LAW-05, CAT-08).
	 */
	readonly exclude = input<readonly AllConsentNames[]>(NO_CATEGORIES);
	/** Show only this category, as a vendor sheet does (NEST-07). */
	readonly only = input<AllConsentNames | undefined>(undefined);
	/**
	 * `'draft'` stages each switch until a Save (EU, every banner panel).
	 * `'immediate'` applies each switch at once, as the US dialog does
	 * (LAW-04).
	 */
	readonly apply = input<'draft' | 'immediate'>('draft');
	/** Surface to attribute an immediate change to. */
	readonly uiSource = input<SaveUISource | undefined>(undefined);
	/** Emits after an immediate change applied, for the dialog's "Saved" cue. */
	readonly applied = output();

	/** @internal */
	protected readonly surfaceName = this.testIdPrefix;

	/** @internal */
	protected readonly groupCopy = computed((): CategoryGroupCopy => {
		const translations = this.#consent.copy();
		return {
			alwaysOn: resolvePrivacyChoicesCopy(translations).alwaysOn,
			vendors: (request) => resolveVendorTableCopy(translations, request),
		};
	});

	/** @internal */
	protected readonly rowModels = computed((): CategoryRowModel[] => {
		const translations = this.#consent.copy();
		const draft = this.#draft.state();
		const exclude = this.exclude();
		const only = this.only();
		return draft.displayedCategories
			.filter(
				(name) =>
					!exclude.includes(name) && (only === undefined || name === only)
			)
			.map((name) => {
				const required = name === 'necessary';
				const checked = required || draft.values[name] === true;
				const listed = this.#vendorsOf(name);
				const title = resolveCategoryTitle(translations, name);
				const description =
					translations.consentTypes[name]?.description ??
					consentTypes.find((type) => type.name === name)?.description;
				return {
					alwaysOn: required,
					checked,
					description: description ? { text: description } : null,
					key: name,
					onToggle: (on: boolean) => this.#toggleCategory(name, listed, on),
					title: { text: title },
					titleText: title,
					vendors: listed.map((vendor) => ({
						checked: checked && this.#granted(vendor),
						description: vendor.description,
						id: vendor.id,
						name: { text: vendor.name ?? vendor.id },
						onToggle: (on: boolean) =>
							this.#toggleVendor(name, listed, vendor, on),
						privacyPolicyUrl: vendor.privacyPolicyUrl,
						toggleable: vendor.disabled !== true,
					})),
				};
			});
	});

	#vendorsOf(category: AllConsentNames): ResolvedVendor[] {
		if (this.vendorMode() === 'none') {
			return [];
		}
		const snapshot = this.#consent.snapshot();
		return vendorsListedUnder(
			{
				model: snapshot.model,
				vendorChoice: this.#consent.vendorChoice(),
				vendors: snapshot.vendors,
			},
			category
		);
	}

	#granted(vendor: ResolvedVendor): boolean {
		return this.#draft.state().vendors[vendor.id] ?? true;
	}

	/** Stage a plan, apply it in the US dialog, and announce it. */
	#commit(
		category: AllConsentNames,
		plan: CategorySwitchPlan,
		changes: { name: string; on: boolean }[]
	): void {
		const draft = this.#draft.draft();
		draft.set(category, plan.on);
		for (const [id, value] of Object.entries(plan.vendors)) {
			draft.setVendor(id, value);
		}
		const applied = this.apply() === 'immediate';
		if (applied) {
			void applyDialogCategories(this.#consent.kernel(), draft, [category], {
				uiSource: this.uiSource(),
			});
			this.applied.emit();
		}
		if (applied || changes.length > 1) {
			this.surfaceSession
				.session()
				.announce(
					resolveSwitchAnnouncement(this.#consent.copy(), { applied, changes })
				);
		}
	}

	#stateOf(category: AllConsentNames, listed: readonly ResolvedVendor[]) {
		return {
			on: this.#draft.state().values[category] === true,
			vendors: Object.fromEntries(
				listed
					.filter((vendor) => vendor.disabled !== true)
					.map((vendor) => [vendor.id, this.#granted(vendor)])
			),
		};
	}

	#toggleCategory(
		category: AllConsentNames,
		listed: readonly ResolvedVendor[],
		on: boolean
	): void {
		const plan = planCategorySwitch(this.#stateOf(category, listed), on);
		this.#commit(category, plan, [
			{ name: resolveCategoryTitle(this.#consent.copy(), category), on },
		]);
	}

	#toggleVendor(
		category: AllConsentNames,
		listed: readonly ResolvedVendor[],
		vendor: ResolvedVendor,
		on: boolean
	): void {
		const plan = planVendorSwitch(
			this.#stateOf(category, listed),
			vendor.id,
			on
		);
		const changes = [{ name: vendor.name ?? vendor.id, on }];
		if (plan.categoryChanged) {
			changes.push({
				name: resolveCategoryTitle(this.#consent.copy(), category),
				on: plan.on,
			});
		}
		this.#commit(category, plan, changes);
	}
}

/** @internal */
export { CATEGORY_GROUP_HOST, CATEGORY_GROUP_IMPORTS, CATEGORY_GROUP_TEMPLATE };
