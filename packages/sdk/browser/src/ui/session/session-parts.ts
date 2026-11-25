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

import { EARLY_TAP_OPT_OUT } from '@inth/sdk-core/surface-actions';
import { resolveActionAppearance } from '@inth/sdk-ui/theme';
import type { Theme } from '@inth/sdk-ui/theme';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import type {
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfaceRowView,
	SurfaceState,
} from '@inth/sdk-ui/utils/envelope-controller';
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
import { cx, el } from '../parts/el';
import type { PartChild } from '../parts/el';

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
	noStyle: boolean;
	theme: Theme | undefined;
}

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
	text: string
) => el('span', langOf(state.text.labelOf(control), state.text.language), text);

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
 * Privacy Choices UI's right-link look, with the CPPA icon on a right
 * whose control names it.
 */
export const linkButton = function linkButton(
	env: SessionEnv,
	params: {
		control: SurfaceControl;
		text: string;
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
		labelSpan(env.state, control, params.text),
		control.icon === OPT_OUT_ICON_KIND ? optOutIcon(env.noStyle) : null,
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

/** A right link and its status, as one entry of a links group. */
export const rightEntry = function rightEntry(
	env: SessionEnv,
	params: {
		control: SurfaceControl;
		text: string;
		testId: string;
		className: string | undefined;
		onClick: () => void;
		exercised: boolean;
		/** The entry's own class: a settings right's row. */
		entryClassName?: string;
		/** A right link of a links group, as opposed to a required link. */
		right?: { right: string | undefined };
		lift?: { right: string; onClick: () => void; className?: string };
	}
): HTMLElement {
	return el(
		'span',
		{ class: cx(env.noStyle, params.entryClassName) },
		linkButton(env, params),
		params.exercised ? statusOutput(env.state, params.control.id) : null,
		params.exercised && params.lift
			? el(
					'button',
					{
						class: cx(env.noStyle, params.lift.className),
						'data-testid': `consent-control-lift-${params.lift.right}`,
						on: { click: params.lift.onClick },
						type: 'button',
					},
					env.state.liftText
				)
			: null
	);
};

/**
 * A switch with the dialog's look: a `role="switch"` button named by its
 * row (SR-06), as #145's choice switch is.
 */
export const switchButton = function switchButton(
	env: SessionEnv,
	params: {
		row: Pick<SurfaceRowView, 'id' | 'checked' | 'disabled' | 'title'>;
		testId: string;
		className: string | undefined;
		onToggle: () => void;
		size?: 'small';
		describedBy?: string;
		children?: PartChild[];
	}
): HTMLElement {
	const { row } = params;
	return bound(
		row.id,
		el(
			'button',
			{
				'aria-checked': row.checked ? 'true' : 'false',
				'aria-describedby': params.describedBy,
				'aria-label': row.title,
				class: cx(env.noStyle, params.className),
				'data-size': env.noStyle ? undefined : params.size,
				'data-state': row.checked ? 'checked' : 'unchecked',
				'data-testid': params.testId,
				disabled: row.disabled,
				on: { click: params.onToggle },
				role: 'switch',
				type: 'button',
			},
			...(params.children ?? [])
		)
	);
};

/** The row `id` in the live state, wherever it nests. */
const findRow = (
	rows: readonly SurfaceRowView[],
	id: string
): SurfaceRowView | undefined =>
	rows.find((r) => r.id === id) ??
	rows.map((r) => findRow(r.children, id)).find(Boolean);

/**
 * The settings rows (§4.6) as the Privacy Choices category group: purpose
 * switches with their nested operation, separate-processing and guardian
 * rows, then objection switches, as React's `SessionCategoryRows` draws
 * them. Edits stage in the controller's draft until Save; objection and
 * step switches press at once. A view refused as stale says so first.
 */
export const categoryRows = function categoryRows(
	env: SessionEnv,
	params: {
		/** `consent-banner` or `consent-dialog`, for the group's test ids. */
		surface: 'consent-banner' | 'consent-dialog';
		idPrefix: string;
		actions: () => SurfaceBoundActions;
		dialog: ClassMap;
		expand: ClassMap;
		stale: boolean;
	}
): HTMLElement | null {
	const { noStyle, state } = env;
	const { dialog } = params;
	const row = (view: SurfaceRowView): HTMLElement => {
		const nameId = `${params.idPrefix}-row-${view.id.replaceAll(/[^\w-]/gu, '-')}`;
		const noteId = `${nameId}-note`;
		return el(
			'div',
			{
				class: cx(noStyle, dialog.category),
				'data-category': view.id,
				'data-testid': `consent-widget-accordion-item-${view.id}`,
			},
			el(
				'div',
				{ class: cx(noStyle, dialog.categoryRow) },
				el(
					'div',
					{ class: cx(noStyle, dialog.categoryText) },
					el(
						'span',
						{
							class: cx(noStyle, dialog.categoryName),
							id: nameId,
							lang: view.lang === state.text.language ? undefined : view.lang,
						},
						view.title
					),
					view.note
						? el(
								'span',
								{ class: cx(noStyle, dialog.categoryDescription), id: noteId },
								view.note
							)
						: null
				),
				switchButton(env, {
					className: dialog.switch,
					describedBy: view.note ? noteId : undefined,
					onToggle: () => {
						const current = findRow(env.now().rowViews, view.id);
						params
							.actions()
							.toggle(view.id, !(current?.checked ?? view.checked));
					},
					row: view,
					testId: `consent-widget-switch-${view.id}`,
				})
			),
			view.children.length > 0
				? el(
						'div',
						{
							class: cx(noStyle, params.expand.group),
							'data-testid': `consent-widget-nested-${view.id}`,
						},
						...view.children.map(row)
					)
				: null
		);
	};
	const note =
		params.stale && state.staleNote
			? el(
					'output',
					{
						class: cx(noStyle, dialog.note),
						'data-testid': `${params.surface}-stale`,
					},
					state.staleNote
				)
			: null;
	if (state.rowViews.length === 0) {
		return note;
	}
	return el(
		'div',
		{
			class: cx(noStyle, params.expand.group),
			'data-testid': `${params.surface}-category-group`,
		},
		note,
		...state.rowViews.map(row)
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
	}
): HTMLButtonElement {
	const appearance =
		params.appearance ??
		resolveActionAppearance(env.theme, params.action, params.primary === true);
	const { noStyle } = env;
	return el(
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
			on: { click: params.onClick },
			type: 'button',
		},
		params.text
	);
};

/**
 * The two-step lift's confirmation (§10.7): last in the settings links,
 * open until its deadline.
 */
export const confirmPanel = function confirmPanel(
	env: SessionEnv,
	dialog: ClassMap
): HTMLElement | null {
	const { confirm, text } = env.state;
	const { noStyle } = env;
	if (!confirm) {
		return null;
	}
	const deadline = new Date(confirm.deadline).toISOString();
	return el(
		'output',
		{
			class: cx(noStyle, dialog.confirm),
			'data-deadline': deadline,
			'data-testid': 'consent-widget-confirm-lift',
			role: 'alert',
		},
		env.state.confirmText,
		' ',
		el(
			'time',
			{ datetime: deadline },
			new Date(confirm.deadline).toLocaleTimeString(text.language, {
				hour: '2-digit',
				minute: '2-digit',
			})
		),
		el(
			'button',
			{
				class: cx(noStyle, dialog.textButton),
				'data-testid': 'consent-widget-confirm-lift-yes',
				on: { click: () => dropRejection(env.controller.confirmLift()) },
				type: 'button',
			},
			env.state.confirmYesText
		),
		el(
			'button',
			{
				class: cx(noStyle, dialog.textButton),
				'data-testid': 'consent-widget-confirm-lift-cancel',
				on: { click: () => env.controller.cancelLift() },
				type: 'button',
			},
			env.state.cancelText
		)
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
		/** Wrap only an equal-weight group (the dialog), or every group (the banner). */
		wrapEqualOnly?: boolean;
		onAction: (action: SurfaceAction) => void;
	}
): PartChild[] {
	const { actions } = params;
	const { noStyle } = env;
	const primary = (action: SurfaceAction) =>
		params.primary?.(action) ?? actions.primaryActions.includes(action);
	const lead = actions.orderedActions.find((a) => actions.equal.includes(a));
	const shared = lead
		? resolveActionAppearance(env.theme, lead, primary(lead))
		: undefined;
	const button = (action: SurfaceAction) => {
		const element = sessionButton(env, {
			action,
			appearance: actions.equal.includes(action)
				? shared
				: params.look?.(action),
			onClick: () => params.onAction(action),
			primary: primary(action),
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
		return [
			el(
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
			),
		];
	});
};

/**
 * A surface's links group (§4.2): rights, objection switches, close, then
 * the lift confirmation; nothing when all are absent.
 */
export const linksBox = function linksBox(
	env: SessionEnv,
	testId: string,
	children: PartChild[]
): HTMLElement | null {
	return children.some(Boolean)
		? el('div', { 'data-testid': testId }, ...children)
		: null;
};

/**
 * The settings' links (§4.2): each right of the envelope with its status,
 * a separate "Allow again" and the two-step confirmation last, after the
 * note of a view refused as stale.
 */
export const settingsLinks = function settingsLinks(
	env: SessionEnv,
	params: {
		host: SurfaceHost;
		actions: () => SurfaceBoundActions;
		dialog: ClassMap;
		rightLink: string | undefined;
	}
): PartChild[] {
	const { dialog } = params;
	const { state } = env;
	return [
		state.staleNote
			? el(
					'output',
					{
						class: cx(env.noStyle, dialog.note),
						'data-testid': 'consent-dialog-stale',
					},
					state.staleNote
				)
			: null,
		linksBox(env, 'consent-dialog-links', [
			...state.rightEntries.map((entry) =>
				rightEntry(env, {
					className: params.rightLink,
					control: entry.control,
					entryClassName: dialog.right,
					exercised: entry.exercised,
					lift: {
						className: dialog.textButton,
						onClick: () => params.actions().lift(entry.control.id, entry.right),
						right: entry.right,
					},
					onClick: () =>
						params
							.actions()
							.pressRight(entry.control.id, params.host, entry.right),
					right: { right: entry.right },
					testId: `consent-banner-right-link-${entry.control.id}`,
					text: entry.label,
				})
			),
			confirmPanel(env, dialog),
		]),
	];
};
