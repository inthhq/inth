/**
 * The options the consent prompt shows in place: the cookie
 * categories in the EU, the rights row and Preferences in the US. Its own
 * chunk, loaded on Customize, or at once by a side Drawer, with the two
 * stylesheets it needs (`expand` and `dialog`), as React's prompt panel
 * loads them.
 *
 * Banner panels always use accordions, never sheets (PERM-01).
 *
 * @internal
 */

import {
	confirmSaleRightThen,
	planCategorySwitch,
	planVendorSwitch,
	pressSaleRight,
	resolveSaleRight,
	vendorsListedUnder,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	CategorySwitchPlan,
	ConsentKernel,
	ResolvedVendor,
	RightOption,
	SaveUISource,
	SurfaceSession,
} from '@inth/sdk/engine';
import type { PreferenceDraft } from '@inth/sdk/preference-draft';
import { getOptOutReceiptData } from '@inth/sdk/surface-actions';
import {
	consentTypes,
	resolveAdvertisingRowCopy,
	resolveCategoryTitle,
	resolvePreferencesRowCopy,
	resolvePrivacyChoicesCopy,
	resolveSaleAnnouncement,
	resolveSaleRightCopy,
	resolveSwitchAnnouncement,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import type {
	PrivacyChoicesPromptVariant,
	SaleAnnouncementOutcome,
} from '@inth/sdk/surface-state';
import type { Translations } from '@inth/sdk/translations';
import {
	revealDisclosure,
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import * as dialogSheet from '@inth/sdk/ui/styles/sheets/dialog';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand';
import type { Theme } from '@inth/sdk/ui/theme';

import { insertSheets } from '../parts/insert-sheets';
import { h } from '../parts/vnode.model';
import type { VChild, VElement } from '../parts/vnode.model';
import {
	bool,
	categoryGroupView,
	CHEVRON_DOWN,
	flag,
	icon,
	rightsRowTestIds,
	rightsRowView,
} from './privacy-choices-views';
import type { CategoryRowModel, ViewEnv } from './privacy-choices-views';
import type { PromptClassNames } from './prompt-class-names';
import { rightsBundleOf } from './prompt.model';

/** The options' rules: the in-place panel, then the dialog's rows over it. */
export const PANEL_SHEETS = [expandSheet, dialogSheet] as const;

/** What the prompt hands its options. */
export interface PanelContext {
	kernel: ConsentKernel;
	session: SurfaceSession;
	/** The prompt's draft, which Save records (EU-03). */
	draft: PreferenceDraft;
	variant: PrivacyChoicesPromptVariant;
	/** Prefix for element ids inside the panel (SR-05). */
	idPrefix: string;
	classNames: PromptClassNames;
	noStyle: boolean;
	theme?: Theme;
	uiSource: SaveUISource;
	/** Ask the prompt to render again. */
	invalidate: () => void;
}

/** The mounted options. */
export interface PromptPanel {
	/** The options' markup for the current state. */
	render: () => VChild;
	/**
	 * Handle a click inside the options.
	 *
	 * @returns Whether the click was the options'.
	 */
	click: (event: MouseEvent) => boolean;
	/** Focus and reveal effects, after the prompt patched the DOM. */
	afterRender: (root: HTMLElement) => void;
	dispose: () => void;
}

type TranslationBundle = Partial<Translations>;

/**
 * Whether a click on a row's text toggles its switch (CAT-10): not on a
 * link or control, nor while the visitor selected text.
 */
const isToggleClick = function isToggleClick(
	event: MouseEvent,
	row: Element
): boolean {
	const target = event.target as Element | null;
	if (target?.closest('a, button, input')) {
		return false;
	}
	const selection = row.ownerDocument.getSelection();
	return !selection || selection.isCollapsed;
};

/**
 * Start the options for a prompt: their sheets go in at once, and the
 * returned panel renders and handles them.
 *
 * @param context - The prompt's kernel, session, draft and classes.
 * @param styles - Where and how to insert the sheets; `null` inserts none.
 */
export const createPromptPanel = function createPromptPanel(
	context: PanelContext,
	styles: { nonce?: string } | null
): PromptPanel {
	if (styles) {
		insertSheets(PANEL_SHEETS, styles.nonce);
	}
	const { kernel, session, draft, idPrefix } = context;
	const { dialog: choices, expand } = context.classNames;
	// The prompt updates `noStyle` and the theme (an experiment arm can
	// change it) on the context before each render, so they are read live.
	let { noStyle, theme } = context;
	const cls = (...names: (string | undefined)[]): string | undefined =>
		noStyle ? undefined : names.filter(Boolean).join(' ') || undefined;

	const openVendors = new Map<AllConsentNames, boolean>();
	let preferencesOpen = false;
	let revealing: AllConsentNames | null = null;
	let wasConfirmationOpen = false;
	let lastNudges = 0;
	let cancelReveal: (() => void) | undefined;
	let cancelVendorReveal: (() => void) | undefined;

	const bundle = (): TranslationBundle | undefined =>
		kernel.getSnapshot().translations?.translations as
			| TranslationBundle
			| undefined;
	const titleOf = (category: AllConsentNames): string =>
		resolveCategoryTitle(bundle(), category);
	const vendorsOf = (category: AllConsentNames): ResolvedVendor[] =>
		vendorsListedUnder(kernel.getSnapshot(), category);
	const granted = (vendor: ResolvedVendor): boolean =>
		draft.getState().vendors[vendor.id] ?? true;
	const rightsBundle = () =>
		rightsBundleOf(kernel.getSnapshot(), getOptOutReceiptData(kernel));
	const viewEnv = (): ViewEnv => ({
		classNames: context.classNames,
		noStyle,
		theme,
	});

	/** The sale row (LAW-01, RIGHT-01..06, GPC-03, GPC-04). */
	const renderRights = (): VElement | null => {
		const snapshot = kernel.getSnapshot();
		const right = resolveSaleRight(snapshot);
		if (!right.available || right.category === null) {
			return null;
		}
		const state = session.getState();
		const open = state.confirmation?.right === 'sale';
		const { model } = snapshot.evaluationPolicy;
		const copy = resolveSaleRightCopy(bundle(), {
			bundle: rightsBundle(),
			locked: right.locked,
			model,
			selected: right.selected,
			source: right.source,
		});
		return rightsRowView(viewEnv(), {
			allowLabel: copy.allow,
			confirm: {
				allow: copy.confirmAllow,
				cancel: copy.confirmCancel,
				description: copy.confirmDescription,
				nudges: open ? (state.confirmation?.nudges ?? 0) : 0,
				open,
				title: copy.confirmTitle,
			},
			description: { text: copy.description },
			groupLabel: copy.groupLabel,
			idKey: 'sale',
			idPrefix,
			locked: right.locked,
			protectLabel: copy.protect,
			selected: right.selected,
			testIds: rightsRowTestIds('consent-banner', 'sale'),
			title: { text: copy.title },
		});
	};

	/** The read-only US advertising row: it follows the sale choice (LAW-05, CAT-08). */
	const renderAdvertising = (on: boolean): VElement => {
		const copy = resolveAdvertisingRowCopy(bundle(), on);
		return h(
			'div',
			{ class: cls(choices.category), 'data-category': 'advertising' },
			h(
				'div',
				{ class: cls(choices.categoryRow) },
				h(
					'div',
					{ class: cls(choices.categoryText) },
					h(
						'span',
						{ class: cls(choices.categoryName), id: `${idPrefix}-advertising` },
						copy.title
					),
					h(
						'span',
						{
							class: cls(choices.categoryDescription),
							id: `${idPrefix}-advertising-description`,
						},
						copy.description
					)
				),
				h(
					'span',
					{
						'aria-describedby': `${idPrefix}-advertising-description`,
						class: cls(choices.categoryState),
					},
					copy.state
				)
			)
		);
	};

	/**
	 * One row per displayed category, `necessary` as "Always on", each with
	 * its vendors behind an accordion; the switches stage into the draft.
	 */
	const renderCategories = (
		exclude: readonly AllConsentNames[],
		footer: VChild
	): VElement => {
		const state = draft.getState();
		const translations = bundle();
		const { alwaysOn } = resolvePrivacyChoicesCopy(translations);
		const rows = state.displayedCategories
			.filter((name) => !exclude.includes(name))
			.map((name): CategoryRowModel => {
				const required = name === 'necessary';
				const checked = required || state.values[name] === true;
				const description =
					translations?.consentTypes?.[name]?.description ??
					consentTypes.find((type) => type.name === name)?.description;
				return {
					alwaysOn: required,
					checked,
					description: description ? { text: description } : null,
					key: name,
					title: { text: titleOf(name) },
					vendors: vendorsOf(name).map((vendor) => ({
						checked: checked && granted(vendor),
						description: vendor.description,
						id: vendor.id,
						name: { text: vendor.name ?? vendor.id },
						privacyPolicyUrl: vendor.privacyPolicyUrl,
						toggleable: vendor.disabled !== true,
					})),
				};
			});
		return categoryGroupView(viewEnv(), {
			copy: {
				alwaysOn,
				vendors: (input) => resolveVendorTableCopy(translations, input),
			},
			footer,
			idPrefix,
			isOpen: (category) =>
				openVendors.get(category as AllConsentNames) === true,
			rows,
			testIdPrefix: 'consent-banner',
		});
	};
	/**
	 * Preferences in a US panel: the categories behind a disclosure. The
	 * category that decides sale follows the rights row instead (LAW-05).
	 */
	const renderUsPreferences = (): VElement => {
		const right = resolveSaleRight(kernel.getSnapshot());
		const sale = right.available ? right.category : null;
		const state = draft.getState();
		const onCount = state.displayedCategories.filter(
			(name) => name !== 'necessary' && name !== sale && state.values[name]
		).length;
		const copy = resolvePreferencesRowCopy(bundle(), onCount);
		const panelId = `${idPrefix}-preferences`;
		return h(
			'div',
			{},
			h(
				'button',
				{
					'aria-controls': panelId,
					'aria-expanded': bool(preferencesOpen),
					class: cls(choices.navRow),
					'data-testid': 'consent-banner-preferences-row',
					type: 'button',
				},
				h(
					'span',
					{ class: cls(choices.navRowLabel) },
					copy.title,
					h(
						'span',
						{ class: cls(choices.navRowMeta) },
						`${copy.summary} · ${copy.onCount}`
					)
				),
				h('span', { class: cls(choices.chevron) }, icon(14, '2', CHEVRON_DOWN))
			),
			h(
				'div',
				{
					class: cls(expand.panel),
					'data-open': bool(preferencesOpen),
					id: panelId,
					inert: flag(!preferencesOpen),
				},
				h(
					'div',
					{ class: cls(expand.inner) },
					h(
						'div',
						{ class: cls(choices.preferencesBody) },
						renderCategories(
							sale ? [sale] : [],
							sale ? renderAdvertising(right.selected === 'allow') : null
						)
					)
				)
			)
		);
	};

	/** Stage a plan and announce the changes the visitor did not press (CAT-04). */
	const commit = (
		category: AllConsentNames,
		plan: CategorySwitchPlan,
		changes: { name: string; on: boolean }[]
	): void => {
		draft.set(category, plan.on);
		for (const [id, value] of Object.entries(plan.vendors)) {
			draft.setVendor(id, value);
		}
		if (changes.length > 1) {
			session.announce(
				resolveSwitchAnnouncement(bundle(), { applied: false, changes })
			);
		}
	};

	const stateOf = (category: AllConsentNames, listed: ResolvedVendor[]) => ({
		on: draft.getState().values[category] === true,
		vendors: Object.fromEntries(
			listed
				.filter((vendor) => vendor.disabled !== true)
				.map((vendor) => [vendor.id, granted(vendor)])
		),
	});

	const toggleCategory = (category: AllConsentNames, on: boolean): void => {
		const listed = vendorsOf(category);
		const plan = planCategorySwitch(stateOf(category, listed), on);
		commit(category, plan, [{ name: titleOf(category), on }]);
	};

	const toggleVendor = (
		category: AllConsentNames,
		vendorId: string,
		on: boolean
	): void => {
		const listed = vendorsOf(category);
		const vendor = listed.find((entry) => entry.id === vendorId);
		if (!vendor || vendor.disabled === true) {
			return;
		}
		const plan = planVendorSwitch(stateOf(category, listed), vendor.id, on);
		const changes = [{ name: vendor.name ?? vendor.id, on }];
		if (plan.categoryChanged) {
			changes.push({ name: titleOf(category), on: plan.on });
		}
		commit(category, plan, changes);
	};

	/** Say what the row recorded, ending in "Saved." (LAW-04). */
	const recorded = (outcome: SaleAnnouncementOutcome): void => {
		session.announce(
			resolveSaleAnnouncement(bundle(), {
				bundle: rightsBundle(),
				model: kernel.getSnapshot().evaluationPolicy.model,
				outcome,
			})
		);
	};

	const press = (option: RightOption): void => {
		const { outcome } = pressSaleRight(kernel, option, {
			uiSource: context.uiSource,
		});
		if (outcome === 'nudge') {
			session.announce(resolvePrivacyChoicesCopy(bundle()).nudge);
		} else if (outcome === 'apply-protect') {
			recorded('protect');
		} else if (outcome === 'apply-allow') {
			recorded('allow');
		} else if (outcome === 'record-default') {
			recorded('recorded');
		}
	};

	const switchValue = (element: Element): boolean =>
		element.getAttribute('aria-checked') === 'true';
	/** The vendor id a vendor switch's test id ends in. */
	const vendorOf = (sw: Element, category: AllConsentNames): string | null => {
		const prefix = `consent-banner-vendor-switch-${category}-`;
		const testId = sw.getAttribute('data-testid') ?? '';
		return testId.startsWith(prefix) ? testId.slice(prefix.length) : null;
	};

	// oxlint-disable-next-line complexity -- One delegated handler for every control in the options.
	const click = (event: MouseEvent): boolean => {
		const target = event.target as Element | null;
		const control = target?.closest<HTMLElement>('[data-testid], [role="row"]');
		if (!control) {
			return false;
		}
		const testId = control.getAttribute('data-testid') ?? '';
		const categoryOf = (element: Element): AllConsentNames | null =>
			(element.closest('[data-category]')?.getAttribute('data-category') ??
				null) as AllConsentNames | null;
		if (testId.startsWith('consent-banner-category-switch-')) {
			const category = categoryOf(control);
			if (category) {
				toggleCategory(category, !switchValue(control));
			}
			return true;
		}
		if (testId.startsWith('consent-banner-vendor-switch-')) {
			const category = categoryOf(control);
			const vendor = category ? vendorOf(control, category) : null;
			if (category && vendor) {
				toggleVendor(category, vendor, !switchValue(control));
			}
			return true;
		}
		if (testId.startsWith('consent-banner-vendor-trigger-')) {
			const category = categoryOf(control);
			if (category) {
				const open = openVendors.get(category) === true;
				if (!open) {
					revealing = category;
				}
				openVendors.set(category, !open);
				context.invalidate();
			}
			return true;
		}
		if (testId === 'consent-banner-preferences-row') {
			preferencesOpen = !preferencesOpen;
			context.invalidate();
			return true;
		}
		if (testId.startsWith('consent-banner-right-option-sale-')) {
			const option = control.getAttribute('data-right-option');
			if (option === 'protect' || option === 'allow') {
				press(option);
			}
			return true;
		}
		if (testId === 'consent-banner-confirm-cancel') {
			session.closeConfirmation();
			return true;
		}
		if (testId === 'consent-banner-confirm-allow') {
			confirmSaleRightThen(
				kernel,
				{ translations: bundle(), uiSource: context.uiSource },
				() => recorded('allow')
			);
			return true;
		}
		// A pointer shortcut like a label's; the switch stays the only
		// keyboard and focus target (CAT-10).
		const row = target?.closest<HTMLElement>('[data-row-toggle]');
		if (row && isToggleClick(event, row)) {
			const sw = row.querySelector('[role="switch"]');
			const category = categoryOf(row);
			if (!(sw && category)) {
				return false;
			}
			const vendor =
				row.getAttribute('role') === 'row' ? vendorOf(sw, category) : null;
			if (vendor) {
				toggleVendor(category, vendor, !switchValue(sw));
			} else {
				toggleCategory(category, !switchValue(sw));
			}
			return true;
		}
		return false;
	};

	const render = (): VChild => {
		({ noStyle, theme } = context);
		const { variant } = context;
		if (variant === 'choice') {
			return renderCategories([], null);
		}
		if (variant === 'us-consent') {
			return [renderRights(), renderUsPreferences()];
		}
		if (variant === 'notice') {
			return renderRights();
		}
		return null;
	};

	// Bring an opened vendor table into view without scrolling its
	// trigger out (LAY-05), unless the surface moved on (PERM-16).
	const revealVendors = (root: HTMLElement): void => {
		if (!revealing) {
			return;
		}
		const category = revealing;
		revealing = null;
		const { token } = session.getState();
		// Kept so a dispose cancels it, as React's surface does on unmount.
		cancelVendorReveal?.();
		cancelVendorReveal = scheduleReveal(
			() => {
				const trigger = root.querySelector(
					`[data-testid="consent-banner-vendor-trigger-${category}"]`
				);
				const panel = root.ownerDocument.getElementById(
					`${idPrefix}-vendors-${category}`
				);
				if (trigger && panel) {
					revealDisclosure(trigger, panel);
				}
			},
			{ isCurrent: () => session.isCurrent(token) }
		);
	};

	const afterRender = (root: HTMLElement): void => {
		const state = session.getState();
		const open = state.confirmation?.right === 'sale';
		const nudges = open ? (state.confirmation?.nudges ?? 0) : 0;
		const confirm = root.querySelector<HTMLElement>(
			'[data-testid="consent-banner-confirm"]'
		);
		const cancel = root.querySelector<HTMLElement>(
			'[data-testid="consent-banner-confirm-cancel"]'
		);
		// Focus follows the confirmation: Cancel when it opens (RIGHT-06),
		// the invoking Allow when it closes from inside it.
		if (open && !wasConfirmationOpen) {
			cancel?.focus({ preventScroll: true });
			const { token } = session.getState();
			cancelReveal?.();
			cancelReveal = scheduleReveal(
				() => {
					if (confirm) {
						revealInScrollBody(confirm);
					}
				},
				{ isCurrent: () => session.isCurrent(token) }
			);
		} else if (
			!open &&
			wasConfirmationOpen &&
			confirm &&
			(confirm.contains(document.activeElement) ||
				document.activeElement === document.body)
		) {
			root
				.querySelector<HTMLElement>(
					'[data-testid="consent-banner-right-option-sale-allow"]'
				)
				?.focus({ preventScroll: true });
		}
		wasConfirmationOpen = open;
		// Replay the shake on every nudge; the red ring stays until it closes.
		if (confirm && nudges > 0 && nudges !== lastNudges) {
			confirm.dataset.nudged = 'false';
			void confirm.offsetWidth;
			confirm.dataset.nudged = 'true';
			cancel?.focus({ preventScroll: true });
		}
		lastNudges = nudges;
		revealVendors(root);
	};

	return {
		afterRender,
		click,
		dispose() {
			cancelReveal?.();
			cancelVendorReveal?.();
		},
		render,
	};
};
