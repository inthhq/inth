/**
 * The contract-2 parts the stock banner, dialog and required links share
 * (impl/sdk.md §4.2), drawn with the Privacy Choices UI's elements and
 * class names. Every control carries `data-inth-control` for the render
 * check and every carrier `data-inth-carrier`, so `mountSessionUI` binds
 * and observes what the live tree renders. The test ids are the
 * contract-2 DOM contract (`@inth/conformance/contract/session-dom-contract`).
 *
 * @packageDocumentation
 * @internal
 */

import type { LegalLinks } from '@inth/sdk-core';
import { EARLY_TAP_OPT_OUT } from '@inth/sdk-core/surface-actions';
import { resolveActionAppearance } from '@inth/sdk-ui/theme';
import type { Theme } from '@inth/sdk-ui/theme';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk-ui/utils/envelope-controller';
import {
	envelopePanel,
	pressPanelRight,
} from '@inth/sdk-ui/utils/envelope-primitives';
import type { PanelText } from '@inth/sdk-ui/utils/envelope-primitives';
import { SESSION_CLASSES } from '@inth/sdk-ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceActions,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk-ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk-ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk-ui/utils/text-direction';

import { dropRejection } from '../../drop-rejection';
import { classes } from '../../generated/styles';
import { createOptOutIcon } from '../create-opt-out-icon';
import type { BrowserSlotKey } from '../create-slot-applier';
import type {
	CategoryGroupView,
	CategoryRowModel,
	VendorMode,
} from '../parts/create-category-group';
import type { RightsRowView } from '../parts/create-sale-rights-row';
import { cx, el } from '../parts/el';
import type { PartChild } from '../parts/el';
import type { ViewEnv } from '../parts/view-env.model';
import type * as PanelModule from '../prompt/panel';
import type { LegalLinksParams } from '../render-legal-links';

/** Marks the surface itself for the render check. */
export const SURFACE_ATTRIBUTE = 'data-inth-surface';
/** Names the carrier whose notice an element delivers once seen. */
export const CARRIER_ATTRIBUTE = 'data-inth-carrier';

/** The class names of a part's presentation, by key; empty with `noStyle`. */
export type ClassMap = Readonly<Record<string, string>>;

/** What every contract-2 part renders against. */
export interface SessionEnv {
	state: SurfaceState;
	/** The state when a handler runs, never the one rendered. */
	now: () => SurfaceState;
	controller: SurfaceController;
	/** The session, for the legal links' URLs `/init` sends. */
	session: Pick<ControllerSession, 'view'>;
	noStyle: boolean;
	theme: Theme | undefined;
	/** What contract 1's parts render against: `noStyle`, the slots and the theme. */
	view: ViewEnv;
}

/**
 * The options or dialog module's presentational parts (`inth.choices.js`
 * and its dialog chunk on a script tag): contract 1's category group and
 * rights row, which the session UI draws its choices with.
 */
export type SessionPanelModule = Pick<
	typeof PanelModule,
	| 'createCategoryGroupView'
	| 'createRightsRowView'
	| 'presentation'
	| 'rightsRowTestIds'
>;

/**
 * The stateful parts the session's choices render with, one per place,
 * kept for the mount's lifetime: an open vendor table, a rights row's
 * focus and nudge carry across renders.
 */
export interface SessionViews {
	categories: (place: string) => CategoryGroupView;
	right: (place: string) => RightsRowView;
	/** Run the effects of the parts the last render drew. */
	after: (params: {
		root: Document | ShadowRoot;
		isCurrent: () => boolean;
	}) => void;
	/** Forget which parts a render drew; call before each. */
	reset: () => void;
	dispose: () => void;
}

/** The parts of `module()`, created on first use. */
export const createSessionViews = function createSessionViews(
	module: () => SessionPanelModule | null
): SessionViews {
	const groups = new Map<string, CategoryGroupView>();
	const rows = new Map<string, RightsRowView>();
	const drawn = new Set<CategoryGroupView | RightsRowView>();
	const take = function take<View extends CategoryGroupView | RightsRowView>(
		views: Map<string, View>,
		place: string,
		create: (parts: SessionPanelModule) => View
	): View {
		let view = views.get(place);
		if (!view) {
			const parts = module();
			if (!parts) {
				throw new Error('@inth/sdk: the consent options are not loaded.');
			}
			view = create(parts);
			views.set(place, view);
		}
		drawn.add(view);
		return view;
	};
	return {
		after(params) {
			for (const view of drawn) {
				view.after(params);
			}
		},
		categories: (place) =>
			take(groups, place, (parts) => parts.createCategoryGroupView()),
		dispose() {
			for (const view of [...groups.values(), ...rows.values()]) {
				view.dispose();
			}
			groups.clear();
			rows.clear();
			drawn.clear();
		},
		reset() {
			drawn.clear();
		},
		right: (place) => take(rows, place, (parts) => parts.createRightsRowView()),
	};
};

/** Marks `element` as the control the envelope names (or the surface). */
export const bound = function bound<ElementType extends Element>(
	control: string,
	element: ElementType
): ElementType {
	element.setAttribute(
		control === 'surface' ? SURFACE_ATTRIBUTE : CONTROL_ATTRIBUTE,
		control === 'surface' ? '' : control
	);
	return element;
};

/** Marks `element` as the carrier of a notice (§4.3). */
export const carrying = function carrying<ElementType extends Element>(
	carrier: CarrierId,
	element: ElementType
): ElementType {
	element.setAttribute(CARRIER_ATTRIBUTE, carrier);
	return element;
};

/** `lang` and `dir` for text in a language other than the surface's (§5.4). */
export const langOf = (
	label: Pick<SurfaceLabel, 'lang'> | null,
	surface: string
): { dir?: string; lang?: string } =>
	label && label.lang !== surface
		? { dir: getTextDirection(label.lang), lang: label.lang }
		: {};

const labelSpan = (
	state: SurfaceState,
	control: SurfaceControl,
	text: string,
	label?: SurfaceLabel | null
) =>
	el(
		'span',
		langOf(
			label === undefined ? state.text.labelOf(control) : label,
			state.text.language
		),
		text
	);

/** The CPPA icon beside "Your Privacy Choices" (§4.6 icon), as #145 draws it. */
const optOutIcon = function optOutIcon(noStyle: boolean): SVGSVGElement {
	const icon = createOptOutIcon(
		noStyle ? undefined : SESSION_CLASSES.optOutIcon
	);
	icon.setAttribute('data-testid', 'consent-opt-out-icon');
	return icon;
};

/**
 * A right link, the notice at collection or the settings link: the
 * Privacy Choices UI's right-link look, with the CPPA icon on every right
 * link, in every region.
 */
export const linkButton = function linkButton(
	env: SessionEnv,
	params: {
		control: SurfaceControl;
		text: string;
		label?: SurfaceLabel | null;
		testId: string;
		className: string | undefined;
		onClick: () => void;
		href?: string;
		/** A right link's `data-action="right"` and the right it names, as React's. */
		right?: { right: string | undefined };
	}
): HTMLElement {
	const { control } = params;
	const attrs = {
		// The script tag replays no early tap.
		[EARLY_TAP_OPT_OUT]: 'off',
		class: cx(env.noStyle, params.className),
		'data-action': params.right ? 'right' : undefined,
		'data-right': params.right?.right,
		'data-testid': params.testId,
		on: { click: params.onClick },
	};
	const children = [
		labelSpan(env.state, control, params.text, params.label),
		control.kind === 'right-link' || control.icon === OPT_OUT_ICON_KIND
			? optOutIcon(env.noStyle)
			: null,
	];
	return bound(
		control.id,
		params.href === undefined
			? el('button', { ...attrs, type: 'button' }, ...children)
			: el('a', { ...attrs, href: params.href }, ...children)
	);
};

/** "Exercised" after a right a visitor used (§4.6). */
export const statusOutput = (state: SurfaceState, id: string): HTMLElement =>
	el(
		'output',
		{ 'data-testid': `consent-control-status-${id}` },
		' ',
		state.exercisedText
	);

/** A right link and its status, as one entry of the required links. */
export const rightEntry = function rightEntry(
	env: SessionEnv,
	params: {
		control: SurfaceControl;
		text: string;
		label?: SurfaceLabel | null;
		testId: string;
		className: string | undefined;
		onClick: () => void;
		exercised: boolean;
	}
): HTMLElement {
	return el(
		'span',
		{},
		linkButton(env, params),
		params.exercised ? statusOutput(env.state, params.control.id) : null
	);
};

/** A stock button, as `consentButton` draws one, for a contract-2 action. */
export const sessionButton = function sessionButton(
	env: SessionEnv,
	params: {
		action: SurfaceAction;
		text: string;
		testId: string;
		onClick: () => void;
		primary?: boolean;
		className?: string;
		appearance?: { mode: string; variant: string };
		/** The slot that styles it, instead of `buttonPrimary` or `buttonSecondary`. */
		slotKey?: BrowserSlotKey;
		disabled?: boolean;
	}
): HTMLButtonElement {
	const appearance =
		params.appearance ??
		resolveActionAppearance(env.theme, params.action, params.primary === true);
	const { noStyle } = env;
	return env.view.ctx.slot(
		el(
			'button',
			{
				// The script tag replays no early tap.
				[EARLY_TAP_OPT_OUT]: 'off',
				class: noStyle
					? undefined
					: [classes.button.button, params.className].filter(Boolean).join(' '),
				'data-action': params.action,
				'data-mode': noStyle ? undefined : appearance.mode,
				'data-size': noStyle ? undefined : 'small',
				'data-testid': params.testId,
				'data-variant': noStyle ? undefined : appearance.variant,
				disabled: params.disabled === true,
				on: { click: params.onClick },
				type: 'button',
			},
			params.text
		),
		params.slotKey ??
			(appearance.variant === 'primary' ? 'buttonPrimary' : 'buttonSecondary')
	);
};

/**
 * A footer's buttons in the envelope's groups and order. The actions of a
 * `weight: 'equal'` group share one look, and a group of more than one
 * sits in the equal-weight group, which sizes them alike (§4.6).
 */
export const actionGroups = function actionGroups(
	env: SessionEnv,
	params: {
		actions: SurfaceActions;
		/** The actions this footer shows; the rest are left out. */
		shows: (action: SurfaceAction) => boolean;
		testId: (action: SurfaceAction) => string;
		/** A look for an action outside an equal-weight group. */
		look?: (
			action: SurfaceAction
		) => { mode: string; variant: string } | undefined;
		primary?: (action: SurfaceAction) => boolean;
		groupClass: string | undefined;
		groupTestId: string | undefined;
		/** The slot each group of more than one takes. */
		slotGroup?: BrowserSlotKey;
		/** The slot Save takes. */
		saveSlot?: BrowserSlotKey;
		/** Save is disabled: nothing to record yet. */
		saveDisabled?: boolean;
		/** Wrap only an equal-weight group (the dialog), or every group (the banner). */
		wrapEqualOnly?: boolean;
		onAction: (action: SurfaceAction) => void;
	}
): PartChild[] {
	const { actions } = params;
	const { noStyle } = env;
	const primary = (action: SurfaceAction) =>
		params.primary?.(action) ?? actions.primaryActions.includes(action);
	const lead =
		actions.orderedActions.find(
			(a) => actions.equal.includes(a) && a !== 'accept'
		) ?? actions.orderedActions.find((a) => actions.equal.includes(a));
	const shared = lead
		? resolveActionAppearance(env.theme, lead, primary(lead))
		: undefined;
	const button = (action: SurfaceAction) => {
		const element = sessionButton(env, {
			action,
			appearance: actions.equal.includes(action)
				? shared
				: params.look?.(action),
			disabled: action === 'save' && params.saveDisabled === true,
			onClick: () => params.onAction(action),
			primary: primary(action),
			slotKey: action === 'save' ? params.saveSlot : undefined,
			testId: params.testId(action),
			// Pack text only: a missing label is already in `state.errors`.
			text: env.state.labels[action] ?? '',
		});
		const id = actions.controls[action];
		return id !== undefined && id !== 'save' ? bound(id, element) : element;
	};
	return actions.actionGroups.flatMap((group): PartChild[] => {
		const buttons = group.filter(params.shows).map(button);
		const equal = group.some((a) => actions.equal.includes(a));
		if (buttons.length <= 1 || (params.wrapEqualOnly && !equal)) {
			return buttons;
		}
		const wrapper = el(
			'div',
			{
				class: cx(
					noStyle,
					params.groupClass,
					equal ? SESSION_CLASSES.equalWeight : undefined
				),
				'data-testid': params.groupTestId,
			},
			...buttons
		);
		return [
			params.slotGroup ? env.view.ctx.slot(wrapper, params.slotGroup) : wrapper,
		];
	});
};

/** Panel text as a part's row text. */
const rowText = (text: PanelText) => ({
	dir: text.dir,
	lang: text.lang,
	text: text.text,
});

/** The surface a contract-2 part draws on, as the adapter names it. */
const whereOf = (surface: 'consent-banner' | 'consent-dialog') =>
	surface === 'consent-banner' ? 'banner' : 'dialog';

/**
 * The envelope's right links as contract 1's rights rows (§4.2, §10.7):
 * Opt out exercises the right at once; Allow on an exercised right asks
 * for the two-step lift, whose confirmation opens in the row. Pressing
 * Allow again while it is open nudges it, and each recorded choice is
 * announced once core has recorded it, as React's `SessionRightsRows`.
 */
export const sessionRightsRows = function sessionRightsRows(
	env: SessionEnv,
	params: {
		surface: 'consent-banner' | 'consent-dialog';
		idPrefix: string;
		/** The source the rows record under; settings' own (`dialog`) when absent. */
		source?: SurfaceSource;
		module: SessionPanelModule;
		views: SessionViews;
		slotKey?: BrowserSlotKey;
		announce: (text: string) => void;
		/** Called after the row recorded a choice, for the dialog's "Saved" cue. */
		onRecorded?: () => void;
	}
): HTMLElement[] {
	const { state } = env;
	const where = params.source === 'dialog' ? 'dialog' : whereOf(params.surface);
	const panel = envelopePanel(state, where);
	const { copy } = panel;
	const actions = () => {
		const live = env.now().actions;
		return params.source ? live.as(params.source) : live;
	};
	/** Say what was recorded, and show the dialog's "Saved" cue. */
	const recorded = () => {
		params.announce(state.slots['announce.saved']);
		params.onRecorded?.();
	};
	return panel.rights.map((right) => {
		const view = params.views.right(
			`${params.surface}:${params.idPrefix}:${right.control.id}:${right.key}`
		);
		return view.render(env.view, {
			allowLabel: copy.allow,
			confirm: {
				allow: copy.confirmAllow,
				cancel: copy.confirmCancel,
				description: copy.confirmDescription,
				nudges: right.nudges,
				onAllow: () => {
					void (async () => {
						const result = await env.controller.confirmLift(
							params.source ?? 'dialog'
						);
						if (result.ok) {
							recorded();
						}
					})();
				},
				onCancel: () => env.controller.cancelLift(),
				open: right.confirming,
				title: copy.confirmTitle,
			},
			description:
				right.note ??
				right.description ??
				(right.selected === 'protect' ? { text: state.exercisedText } : null),
			groupLabel: right.title.text,
			idKey: `right-${right.key}`.replaceAll(/[^\w-]/gu, '-'),
			idPrefix: params.idPrefix,
			locked: right.locked,
			onPress: (option) => {
				// The row as it stands now: a press acts on the live question.
				const live =
					envelopePanel(env.now(), where).rights.find(
						(r) => r.control.id === right.control.id && r.key === right.key
					) ?? right;
				const asked = live.confirming;
				const press = pressPanelRight(actions(), live, option);
				if (press.outcome === 'cancel') {
					// Opt out with the question open: it stays opted out.
					env.controller.cancelLift();
					return;
				}
				if (press.outcome === 'confirm' && asked) {
					// Asked again with the question open: say it again.
					params.announce(copy.confirmTitle);
				}
				// Say "saved" once core has recorded the opt-out, never for a
				// press it refused.
				void (async () => {
					if (press.recorded && (await press.recorded)) {
						recorded();
					}
				})();
			},
			protectLabel: copy.protect,
			rowAttrs: { [CONTROL_ATTRIBUTE]: right.control.id },
			selected: right.selected,
			slotKey: params.slotKey,
			testIds: params.module.rightsRowTestIds(params.surface, right.key),
			title: rowText(right.title),
		});
	});
};

/**
 * The envelope's settings rows as contract 1's category group (§4.2): the
 * always-on row, each purpose switch with its operation, separate and
 * step switches in its vendor table, then the objection switches. Edits
 * stage in the controller's draft until Save; objection and step switches
 * press at once. A first-layer objection delivers its objection route once
 * visible (§4.6). A view refused as stale says so first.
 */
export const sessionCategoryGroup = function sessionCategoryGroup(
	env: SessionEnv,
	params: {
		surface: 'consent-banner' | 'consent-dialog';
		idPrefix: string;
		source?: SurfaceSource;
		module: SessionPanelModule;
		view: CategoryGroupView;
		stale: boolean;
		vendors?: VendorMode;
		only?: string;
		onOpenVendors?: (category: string, opener: string) => void;
		rerender: () => void;
		slotKey?: BrowserSlotKey;
		vendorTableSlotKey?: BrowserSlotKey;
	}
): HTMLElement[] {
	const { noStyle, state } = env;
	const where = params.source === 'dialog' ? 'dialog' : whereOf(params.surface);
	const panel = envelopePanel(state, where);
	const listed = panel.categories;
	const shown =
		params.only === undefined
			? listed
			: listed.filter((c) => c.key === params.only);
	// A first-layer objection presses on the banner's own view.
	const firstLayer = new Set(
		panel.firstLayerObjections.flatMap((c) => (c.control ? [c.control.id] : []))
	);
	const toggle = (control: string, on: boolean) => {
		const live = env.now();
		if (firstLayer.has(control)) {
			dropRejection(
				live.banner?.actions.press(control, { value: on }) ?? Promise.resolve()
			);
		} else {
			(params.source ? live.actions.as(params.source) : live.actions).toggle(
				control,
				on
			);
		}
	};
	const rows = shown.map((category): CategoryRowModel => {
		const id = category.control?.id;
		const carries = id !== undefined && firstLayer.has(id);
		return {
			alwaysOn: category.alwaysOn,
			checked: category.checked,
			description: category.description ? rowText(category.description) : null,
			disabled: category.disabled && !category.alwaysOn,
			key: category.key,
			note: category.note ? rowText(category.note) : null,
			onToggle: (on) => {
				if (id !== undefined) {
					toggle(id, on);
				}
			},
			switchAttrs:
				id === undefined
					? undefined
					: {
							[CARRIER_ATTRIBUTE]: carries ? `objection:${id}` : undefined,
							[CONTROL_ATTRIBUTE]: id,
						},
			title: rowText(category.title),
			titleText: category.title.text,
			vendors: category.vendors.map((vendor) => ({
				checked: vendor.checked,
				description: vendor.purpose?.text,
				descriptionLang: vendor.purpose?.lang,
				disabled: vendor.disabled,
				id: vendor.key,
				name: rowText(vendor.name),
				onToggle: (on: boolean) => toggle(vendor.control.id, on),
				privacyPolicyUrl: vendor.policyUrl,
				switchAttrs: { [CONTROL_ATTRIBUTE]: vendor.control.id },
				toggleable: true,
			})),
		};
	});
	const classMap = params.module.presentation.classes;
	const note =
		params.stale && state.staleNote
			? el(
					'output',
					{
						class: cx(noStyle, classMap.note),
						'data-testid': `${params.surface}-stale`,
					},
					state.staleNote
				)
			: null;
	if (rows.length === 0) {
		return note ? [note] : [];
	}
	const group = params.view.render(env.view, {
		copy: { alwaysOn: panel.copy.alwaysOn, vendors: panel.copy.vendors },
		idPrefix: params.idPrefix,
		onOpenVendors: params.onOpenVendors,
		rerender: params.rerender,
		rows,
		slotKey: params.slotKey,
		testIdPrefix: params.surface,
		vendorTableSlotKey: params.vendorTableSlotKey,
		vendors: params.vendors,
	});
	return note ? [note, group] : [group];
};

/** The pack's slot for each legal link. */
const LEGAL_LINK_SLOTS = {
	cookiePolicy: 'link.cookie-policy',
	privacyPolicy: 'link.privacy-policy',
} as const;

/**
 * The inputs of `renderLegalLinks` for `keys`: labelled from the pack
 * (`link.*`), each at the URL `/init` sends, else the host's (§5).
 */
export const sessionLegalLinks = function sessionLegalLinks(
	state: SurfaceState,
	session: SessionEnv['session'],
	host: LegalLinks | undefined,
	keys: readonly (keyof LegalLinks)[] | null | undefined
): Pick<LegalLinksParams, 'keys' | 'labels' | 'legalLinks'> {
	const urls: Readonly<Record<string, string>> = session.view?.legalLinks ?? {};
	const shown = (keys ?? []).filter(
		(key): key is keyof typeof LEGAL_LINK_SLOTS => key in LEGAL_LINK_SLOTS
	);
	const legalLinks = Object.fromEntries(
		shown.map((key) => [
			key,
			{
				...host?.[key],
				href: urls[key] ?? host?.[key]?.href,
				label: undefined,
			},
		])
	) as LegalLinks;
	const labels = Object.fromEntries(
		shown.map((key) => [key, state.text.ui(LEGAL_LINK_SLOTS[key])])
	);
	return { keys: shown, labels, legalLinks };
};
