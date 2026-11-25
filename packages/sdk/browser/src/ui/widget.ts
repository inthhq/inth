import {
	consentTypes,
	resolveCategoryTitle,
	resolveVendorListCopy,
	vendorsListedUnder,
} from '@inth/sdk-core';
import type {
	AllConsentNames,
	ConsentSnapshot,
	PresentationAction,
} from '@inth/sdk-core';
import { createPreferenceDraft } from '@inth/sdk-core/preference-draft';
import type { CompleteTranslations } from '@inth/sdk-translations';

import { classes } from '../generated/styles';
import { renderActionFooter, resolveActions } from './actions';
import { renderBranding } from './branding';
import { resolveCopy } from './copy';
import { cx, h, svg } from './dom';
import type { SessionPreferences, SessionRow, SurfaceContext } from './surface';
import { createVendorList } from './vendor-list';
import type { VendorList } from './vendor-list';

/** The preference list plus its footer. */
export interface Widget {
	/** The widget root. */
	readonly element: HTMLElement;
	/** Reconcile the rows and switches with a snapshot. */
	sync: (snapshot: ConsentSnapshot) => void;
	/** Drop unsaved toggles. */
	resetDraft: () => void;
}

/** Options for {@link createWidget}. */
export interface WidgetOptions {
	/** Drop the "Secured by" tag. Defaults to `true`. */
	hideBranding?: boolean;
}

const PLUS = 'M5 12h14M12 5v14';
const MINUS = 'M5 12h14';

const { accordion, switch: switchStyles } = classes;

interface Row<Name extends string = AllConsentNames> {
	name: Name;
	item: HTMLElement;
	trigger: HTMLElement;
	arrow: SVGSVGElement;
	content: HTMLElement;
	switchButton: HTMLButtonElement;
	vendorList: VendorList | null;
}

interface RowCopy<Name extends string = AllConsentNames> {
	name: Name;
	title: string;
	description: string;
	disabled: boolean;
}

const resolveRowCopy = function resolveRowCopy(
	t: CompleteTranslations,
	name: AllConsentNames
): RowCopy {
	const type = consentTypes.find((candidate) => candidate.name === name);
	return {
		description: t.consentTypes[name]?.description ?? type?.description ?? '',
		disabled: type?.disabled ?? false,
		name,
		title: resolveCategoryTitle(t, name),
	};
};

const buildArrow = function buildArrow(): SVGSVGElement {
	const arrow = svg('0 0 24 24', [PLUS], {
		fill: 'none',
		stroke: 'currentColor',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
		'stroke-width': '2',
	});
	for (const path of arrow.querySelectorAll('path')) {
		path.setAttribute('fill', 'none');
	}
	return arrow;
};

const buildSwitch = function buildSwitch(
	copy: RowCopy<string>,
	ctx: Pick<SurfaceContext, 'noStyle' | 'slot'>,
	onToggle: () => void
): HTMLButtonElement {
	const { noStyle } = ctx;
	const element = h(
		'button',
		{
			'aria-label': copy.title,
			class: noStyle ? '' : cx(switchStyles.root, switchStyles.rootSmall),
			'data-disabled': copy.disabled ? '' : undefined,
			'data-slot': 'switch',
			'data-testid': `consent-widget-switch-${copy.name}`,
			disabled: copy.disabled,
			onclick: onToggle,
			role: 'switch',
			type: 'button',
		},
		h(
			'span',
			{
				class: noStyle ? '' : cx(switchStyles.track, switchStyles.trackSmall),
				'data-slot': 'switch-track',
			},
			h('span', {
				class: noStyle ? '' : cx(switchStyles.thumb, switchStyles.thumbSmall),
				'data-slot': 'switch-thumb',
			})
		)
	);
	return ctx.slot(element, 'toggle');
};

const buildContent = function buildContent(
	copy: RowCopy<string>,
	ids: { trigger: string; content: string },
	noStyle: boolean,
	extra: (Node | null | undefined)[]
): HTMLElement {
	return h(
		'div',
		{
			'aria-labelledby': ids.trigger,
			class: noStyle ? '' : accordion.content,
			'data-slot': 'preference-item-content',
			'data-testid': `consent-widget-accordion-content-${copy.name}`,
			id: ids.content,
		},
		h(
			'div',
			{
				class: noStyle ? '' : accordion.contentViewport,
				'data-slot': 'preference-item-content-viewport',
			},
			h(
				'div',
				{
					class: noStyle ? '' : accordion.contentInner,
					'data-slot': 'preference-item-content-inner',
				},
				copy.description,
				...extra
			)
		)
	);
};

const patchSwitch = function patchSwitch(
	row: Row<string>,
	checked: boolean
): void {
	row.switchButton.setAttribute('aria-checked', String(checked));
	row.switchButton.setAttribute(
		'data-state',
		checked ? 'checked' : 'unchecked'
	);
};

const patchOpen = function patchOpen(row: Row<string>, open: boolean): void {
	const state = open ? 'open' : 'closed';
	row.item.setAttribute('data-state', state);
	row.trigger.setAttribute('data-state', state);
	row.trigger.setAttribute('aria-expanded', String(open));
	row.content.setAttribute('data-state', state);
	row.content.setAttribute('aria-hidden', String(!open));
	if (open) {
		row.content.removeAttribute('inert');
	} else {
		row.content.setAttribute('inert', '');
	}
	row.arrow.querySelector('path')?.setAttribute('d', open ? MINUS : PLUS);
};

/**
 * The category list the preference centre renders.
 *
 * Toggles stage into a `@inth/sdk/preference-draft` draft until the
 * visitor saves, the way every other adapter treats them; "Accept all" and
 * "Reject all" discard it. Each category lists its declared vendors with a
 * switch per vendor: vendor switches stage into the same draft, are
 * disabled while their category is off in it, and Save records only the
 * vendors the visitor moved. When the policy or the vendor list changes
 * under a staged edit, a notice asks the visitor to review before saving.
 */
// oxlint-disable-next-line max-lines-per-function -- Rows, draft and footer are one unit.
export const createWidget = function createWidget(
	ctx: SurfaceContext,
	options: WidgetOptions = {}
): Widget {
	const { noStyle, slot } = ctx;
	const hideBranding = options.hideBranding ?? true;

	const draft = createPreferenceDraft(ctx.client.kernel, {
		defaults: ctx.client.presentation?.preferences?.defaults,
	});
	const openVendorCards = new Set<string>();
	let openItem: string | null = null;
	let rows: Row[] = [];
	let sessionRows: Row<string>[] = [];
	let review: HTMLElement | null = null;
	let renderedFrom: {
		categories: string;
		translations: ConsentSnapshot['translations'];
		policyRule: ConsentSnapshot['policyRule'];
		experiment: ConsentSnapshot['experiment'];
		vendorChoice: ConsentSnapshot['vendorChoice'];
		vendors: ConsentSnapshot['vendors'];
		session: string | undefined;
	} | null = null;
	let detach: (() => void) | undefined;

	const element = slot(
		h('div', {
			class: noStyle ? '' : classes.manager.manager,
			'data-testid': 'consent-widget-root',
		}),
		'consentWidget'
	);

	const isChecked = (name: AllConsentNames): boolean =>
		draft.getState().values[name];

	const patchVendors = function patchVendors(): void {
		const { vendors } = draft.getState();
		for (const row of rows) {
			row.vendorList?.patch(
				isChecked(row.name),
				(vendorId) => vendors[vendorId] ?? true
			);
		}
	};

	/** Show or hide the review notice and bring every switch up to date. */
	const patchAll = function patchAll(): void {
		for (const row of rows) {
			patchSwitch(row, isChecked(row.name));
		}
		patchVendors();
		review?.toggleAttribute('hidden', !draft.getState().isStale);
	};

	const setOpen = function setOpen(name: string): void {
		openItem = openItem === name ? null : name;
		for (const row of [...rows, ...sessionRows]) {
			patchOpen(row, openItem === row.name);
		}
	};

	const toggle = function toggle(name: AllConsentNames): void {
		draft.set(name, !isChecked(name));
		patchAll();
	};

	const toggleVendor = function toggleVendor(
		vendorId: string,
		granted: boolean
	): void {
		draft.setVendor(vendorId, granted);
		// One vendor can sit under several categories; every row follows.
		patchAll();
	};

	/** One accordion row with its switch; `extra` goes in the content under the description. */
	const buildItem = function buildItem<Name extends string>(
		copy: RowCopy<Name>,
		extra: (Node | null | undefined)[],
		onToggle: () => void
	): Row<Name> {
		const { name } = copy;
		const ids = {
			content: `inth-pref-${name}-content`,
			trigger: `inth-pref-${name}-trigger`,
		};
		const arrow = buildArrow();
		const trigger = h(
			'button',
			{
				'aria-controls': ids.content,
				class: noStyle ? '' : accordion.trigger,
				'data-slot': 'preference-item-trigger',
				'data-testid': `consent-widget-accordion-trigger-${name}`,
				id: ids.trigger,
				onclick: () => {
					setOpen(name);
				},
				type: 'button',
			},
			h(
				'span',
				{
					class: noStyle ? '' : accordion.arrow,
					'data-slot': 'preference-item-leading',
					'data-testid': `consent-widget-accordion-arrow-${name}`,
				},
				arrow
			),
			h(
				'span',
				{ 'data-slot': 'preference-item-header' },
				h(
					'span',
					{
						class: noStyle ? '' : accordion.title,
						'data-slot': 'preference-item-title',
					},
					copy.title
				)
			)
		);
		const switchButton = buildSwitch(copy, ctx, () => {
			if (!copy.disabled) {
				onToggle();
			}
		});
		const content = buildContent(copy, ids, noStyle, extra);
		const item = h(
			'div',
			{
				class: noStyle ? '' : accordion.item,
				'data-disabled': copy.disabled ? '' : undefined,
				'data-slot': 'preference-item',
				'data-testid': `consent-widget-accordion-item-${name}`,
			},
			h(
				'div',
				{ class: noStyle ? '' : accordion.triggerRow },
				trigger,
				h(
					'div',
					{
						class: noStyle ? '' : accordion.control,
						'data-slot': 'preference-item-control',
					},
					switchButton
				)
			),
			content
		);
		const row: Row<Name> = {
			arrow,
			content,
			item,
			name,
			switchButton,
			trigger,
			vendorList: null,
		};
		patchOpen(row, openItem === name);
		return row;
	};

	const buildRow = function buildRow(
		snapshot: ConsentSnapshot,
		copy: RowCopy,
		t: CompleteTranslations
	): Row {
		const { name } = copy;
		const vendorList = createVendorList({
			category: name,
			copy: resolveVendorListCopy(t),
			noStyle,
			onToggle: toggleVendor,
			openCards: openVendorCards,
			slot,
			vendors: vendorsListedUnder(snapshot, name),
		});
		const row = buildItem(copy, [vendorList?.element], () => toggle(name));
		row.vendorList = vendorList;
		patchSwitch(row, isChecked(name));
		return row;
	};

	/**
	 * An envelope row. Its note and nested operation, separate and step rows
	 * sit under the switch row, outside the collapsed content, so every
	 * control stays visible.
	 */
	const buildSessionRow = function buildSessionRow(
		session: SessionPreferences,
		entry: SessionRow
	): Row<string> {
		const row = buildItem(
			{
				description: '',
				disabled: entry.disabled,
				name: entry.id,
				title: entry.title,
			},
			[],
			() => session.toggle(entry.id, !entry.checked)
		);
		patchSwitch(row, entry.checked);
		row.switchButton.setAttribute('data-inth-control', entry.id);
		sessionRows.push(row);
		if (entry.note || entry.children.length > 0) {
			row.item.insertBefore(
				h(
					'div',
					{
						class: noStyle ? '' : accordion.list,
						'data-testid': `consent-widget-nested-${entry.id}`,
					},
					entry.note ? h('p', {}, entry.note) : null,
					...entry.children.map((child) => buildSessionRow(session, child).item)
				),
				row.content
			);
		}
		return row;
	};

	const buildFooter = function buildFooter(
		snapshot: ConsentSnapshot,
		labels: Record<PresentationAction, string>,
		env: SessionPreferences | null
	): HTMLElement {
		const resolved = resolveActions(
			snapshot,
			'preferences',
			ctx.client.presentation,
			undefined,
			ctx.client.theme
		);
		const testIds: Record<PresentationAction, string> = {
			accept: 'consent-widget-footer-accept-all-button',
			customize: 'consent-widget-footer-customize-button',
			dismiss: 'consent-widget-footer-dismiss-button',
			reject: 'consent-widget-reject-button',
			save: 'consent-widget-footer-save-button',
		};
		return renderActionFooter({
			actions: env ? { ...resolved, ...env } : resolved,
			buttonTestId: (action) => testIds[action],
			footerClassName: classes.manager.footer,
			footerSlot: 'consentWidgetFooter',
			groupSlot: 'consentWidgetFooterSubGroup',
			label: (action) => env?.label(action) ?? labels[action],
			noStyle,
			onAction: (action) => {
				if (env) {
					env.onAction(action, ctx);
					return;
				}
				// Accept all and Reject all supersede every staged switch.
				if (action === 'accept' || action === 'reject') {
					draft.reset();
					void (action === 'accept'
						? ctx.client.acceptAll()
						: ctx.client.rejectAll());
					return;
				}
				// The displayed categories and only the vendors the visitor
				// moved; nothing while the draft is stale.
				const input = draft.toSaveInput();
				if (input) {
					void ctx.client.save(input);
				} else {
					patchAll();
				}
			},
			slot,
			subGroupTestId: 'consent-widget-footer-sub-group',
			testId: 'consent-widget-footer',
			theme: ctx.client.theme,
		});
	};

	const rebuild = function rebuild(snapshot: ConsentSnapshot): void {
		const { t, dir, actions } = resolveCopy(snapshot);
		const categories = draft.getState().displayedCategories;
		const env = ctx.session?.preferences() ?? null;
		detach?.();
		element.replaceChildren();
		element.setAttribute('dir', dir);
		sessionRows = [];
		rows = env
			? []
			: categories.map((name) =>
					buildRow(snapshot, resolveRowCopy(t, name), t)
				);
		review = h(
			'div',
			{ 'data-testid': 'consent-widget-review', role: 'alert' },
			'The privacy policy changed. Review the current choices before saving. ',
			h(
				'button',
				{
					onclick: () => {
						draft.reset();
						patchAll();
					},
					type: 'button',
				},
				'Review choices'
			)
		);

		const list = slot(
			h('div', {
				class: noStyle ? '' : accordion.list,
				'data-testid': 'consent-widget-accordion',
			}),
			'consentWidgetAccordion'
		);
		for (const row of rows) {
			list.append(row.item);
		}
		for (const entry of env?.rows ?? []) {
			list.append(buildSessionRow(env as SessionPreferences, entry).item);
		}
		if (env) {
			review = null;
		}
		element.append(
			review ?? '',
			list,
			buildFooter(snapshot, actions, env),
			...(env?.extras(ctx) ?? [])
		);
		patchAll();
		detach = env?.attach(element);
		const branding = slot(
			renderBranding({
				branding: snapshot.branding,
				hide: hideBranding,
				noStyle,
				securedBy: t.common.securedBy,
				surface: 'widget',
			}),
			'consentWidgetTag'
		);
		if (branding) {
			element.append(branding);
		}
		renderedFrom = {
			categories: categories.join(','),
			experiment: snapshot.experiment,
			policyRule: snapshot.policyRule,
			session: ctx.session?.key(),
			translations: snapshot.translations,
			vendorChoice: snapshot.vendorChoice,
			vendors: snapshot.vendors,
		};
	};

	return {
		element,
		resetDraft() {
			draft.reset();
		},
		sync(snapshot) {
			draft.setDefaults(ctx.client.presentation?.preferences?.defaults);
			const categories = draft.getState().displayedCategories.join(',');
			if (
				!renderedFrom ||
				renderedFrom.categories !== categories ||
				renderedFrom.translations !== snapshot.translations ||
				renderedFrom.policyRule !== snapshot.policyRule ||
				renderedFrom.experiment !== snapshot.experiment ||
				renderedFrom.vendors !== snapshot.vendors ||
				renderedFrom.vendorChoice !== snapshot.vendorChoice ||
				renderedFrom.session !== ctx.session?.key()
			) {
				rebuild(snapshot);
				return;
			}
			patchAll();
		},
	};
};
