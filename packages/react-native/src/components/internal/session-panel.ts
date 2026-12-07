/**
 * Contract 2 on the Privacy Choices parts the stock surfaces draw under
 * contract 1: the envelope as the inputs of the category group, the vendor
 * table, the rights row and the notice's action, so the contract-2 banner
 * and dialog use the same rows as contract 1 with the pack's words.
 *
 * - purpose switches → category rows, with the always-on row of strictly
 *   necessary uses first;
 * - operation, separate and consent-step switches → the vendor table under
 *   their purpose;
 * - objection switches → category rows of their own, first-layer ones too:
 *   they show with the options Customize opens, never on the first layer;
 * - right links → one rights row per right with the Opt out / Allow
 *   options, the two-step lift as the row's confirmation;
 * - a notice's first-layer right link, else a right link elsewhere, else
 *   its settings link → the notice's action, which opens the options.
 *
 * This mirrors `envelopePanel` in `@inth/sdk/ui` (the web reference) over
 * the React Native session. Every word is the pack's.
 */

import type { Envelope, EnvelopeControl } from '../../protocol';
import { DRAFT_KINDS, shownValue } from '../../session/session-draft';
import { controlLabel } from '../../session/session-text';
import type { SessionText } from '../../session/session-text';
import type {
	ConsentSession,
	PendingOptBackInRequest,
	PressOptions,
} from '../../session/types';
import { pendingLiftOf, signalHolds } from './session-rights';
import { rightTitle } from './session-rows';

/** One line of a category's vendor table: an operation, separate or step switch. */
export interface PanelVendor {
	/** Its key in test ids: the operation for an operation switch, else the control id. */
	readonly key: string;
	readonly control: EnvelopeControl;
	readonly name: string;
	/** The purpose column: the row's note (a guardian's step, a lock reason), if any. */
	readonly purpose: string;
	readonly checked: boolean;
	readonly disabled: boolean;
}

/** One category row: a purpose switch, an objection switch, or the always-on row. */
export interface PanelCategory {
	/** Its key in test ids: the purpose, else the control id. */
	readonly key: string;
	/** `null` for the always-on row, which has no control. */
	readonly control: EnvelopeControl | null;
	readonly title: string;
	/** The purpose's description, then the row's note, one under the other. */
	readonly description: string;
	readonly alwaysOn: boolean;
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly vendors: readonly PanelVendor[];
}

/** A right as the rights row shows it. */
export interface PanelRight {
	/** Its key in test ids: the right's id. */
	readonly key: string;
	readonly control: EnvelopeControl;
	readonly right: string;
	readonly title: string;
	/**
	 * Under the title: the pack's `control.<id>.description` when it has
	 * one, then the lock note, else `status.exercised` once exercised.
	 */
	readonly description: string;
	/** `protect` once exercised, else `allow`. */
	readonly selected: 'protect' | 'allow';
	/** The other option cannot be chosen: a lock or a signal holds it. */
	readonly locked: boolean;
	/** The two-step lift waiting for its confirmation on this right. */
	readonly confirming: PendingOptBackInRequest | undefined;
	readonly icon: EnvelopeControl['icon'];
}

/** The notice's own action on the banner: it opens the options. */
export interface PanelNoticeAction {
	readonly control: EnvelopeControl;
	readonly label: string;
	/** `right`: a right link; `settings`: the settings link. */
	readonly kind: 'right' | 'settings';
}

/** The vendor table's words for one category. */
export interface PanelVendorCopy {
	readonly trigger: string;
	readonly triggerSuffix: string;
	readonly onCount: string;
	readonly table: string;
}

/** The panel's own words, all from the pack. */
export interface PanelCopy {
	readonly alwaysOn: string;
	readonly protect: string;
	readonly allow: string;
	readonly confirmTitle: string;
	readonly confirmDescription: string;
	readonly confirmAllow: string;
	readonly confirmCancel: string;
	readonly vendors: (input: {
		readonly category: string;
		readonly count: number;
		readonly onCount: number;
		readonly open: boolean;
	}) => PanelVendorCopy;
}

/** What the contract-2 options show. */
export interface SessionPanel {
	/** Purpose rows with their vendors, the always-on row first; then objections. */
	readonly categories: readonly PanelCategory[];
	readonly rights: readonly PanelRight[];
	/** The notice-at-collection link and the signal status line. */
	readonly links: readonly EnvelopeControl[];
	readonly copy: PanelCopy;
}

/**
 * The panel's words for `text`.
 *
 * @param text - The session's text view.
 * @returns The words.
 */
export const panelCopy = function panelCopy(
	text: SessionText | null
): PanelCopy {
	const panel: SessionText['panel'] = (slot, variables) =>
		text?.panel(slot, variables) ?? '';
	const ui: SessionText['ui'] = (slot) => text?.ui(slot) ?? '';
	return {
		allow: panel('right.option.allow'),
		alwaysOn: panel('status.always-on'),
		confirmAllow: ui('confirm.opt-back-in.yes'),
		confirmCancel: ui('control.cancel'),
		confirmDescription: panel('confirm.opt-back-in.description'),
		confirmTitle: ui('confirm.opt-back-in'),
		protect: panel('right.option.protect'),
		vendors: ({ category, count, onCount, open }) => {
			const one = count === 1;
			let trigger: string;
			if (open) {
				trigger = one
					? panel('vendors.hide-one')
					: panel('vendors.hide', { count });
			} else {
				trigger = one
					? panel('vendors.view-one')
					: panel('vendors.view', { count });
			}
			return {
				onCount: panel('vendors.on-count', { count: onCount }),
				table: panel('vendors.table', { category }),
				trigger,
				triggerSuffix: panel('vendors.for', { category }),
			};
		},
	};
};

/**
 * Whether the stock UI can act on a control. A guardian's step needs the
 * guardian's session, which the stock surfaces never hold: the line shows,
 * locked, and says so.
 */
const actionable = (control: EnvelopeControl): boolean =>
	control.disabled !== true &&
	!(control.kind === 'consent-step' && control.actor === 'guardian');

const valueOf = (
	control: EnvelopeControl,
	staged: ReadonlyMap<string, boolean>
): boolean =>
	DRAFT_KINDS.has(control.kind)
		? shownValue(control, staged)
		: control.value === true;

const lines = (...each: readonly string[]): string =>
	each.filter((line) => line !== '').join('\n');

interface PanelContext {
	readonly staged: ReadonlyMap<string, boolean>;
	readonly text: SessionText | null;
}

/** Every line nested under a purpose, at any depth, as its vendor table. */
const vendorsOf = function vendorsOf(
	parent: EnvelopeControl,
	all: readonly EnvelopeControl[],
	context: PanelContext
): PanelVendor[] {
	return all
		.filter((each) => each.parent === parent.id)
		.flatMap((control) => [
			{
				checked: valueOf(control, context.staged),
				control,
				disabled: !actionable(control),
				key:
					control.kind === 'operation-switch' && control.operation !== undefined
						? control.operation
						: control.id,
				name: controlLabel(context.text, control),
				purpose: context.text?.note(control) ?? '',
			},
			...vendorsOf(control, all, context),
		]);
};

const categoryOf = function categoryOf(
	control: EnvelopeControl,
	all: readonly EnvelopeControl[],
	context: PanelContext
): PanelCategory {
	const { text } = context;
	const [purpose] = control.purposes ?? [];
	return {
		alwaysOn: false,
		checked: valueOf(control, context.staged),
		control,
		description: lines(
			text?.description(control) ?? '',
			text?.note(control) ?? ''
		),
		disabled: !actionable(control),
		key:
			control.kind === 'purpose-switch' && purpose !== undefined
				? purpose
				: control.id,
		title: controlLabel(text, control),
		vendors: vendorsOf(control, all, context),
	};
};

/** The always-on row of strictly necessary uses, as contract 1 lists it first. */
const alwaysOnRow = (text: SessionText | null): PanelCategory => ({
	alwaysOn: true,
	checked: true,
	control: null,
	description: text?.panel('necessary.description') ?? '',
	disabled: true,
	key: 'necessary',
	title: text?.panel('necessary.title') ?? '',
	vendors: [],
});

/**
 * Every right of the envelope's right links, one row each, with its status
 * and its open confirmation.
 */
const rightsOf = function rightsOf(
	session: ConsentSession,
	envelope: Envelope,
	text: SessionText | null,
	pendingOptBackIns: readonly PendingOptBackInRequest[]
): PanelRight[] {
	return envelope.controls
		.filter((control) => control.kind === 'right-link')
		.flatMap((control) =>
			(control.rights ?? []).map((right) => {
				const exercised = control.exercised?.includes(right) === true;
				const own = text?.slot(`control.${control.id}.description`)?.text ?? '';
				const note = text?.note(control) ?? '';
				const status = exercised ? (text?.ui('status.exercised') ?? '') : '';
				return {
					confirming: exercised
						? pendingLiftOf(pendingOptBackIns, control.id, right)
						: undefined,
					control,
					description: lines(own, note === '' ? status : note),
					icon:
						session.policy?.rights.find((each) => each.id === right)?.icon ??
						control.icon,
					key: right,
					locked: control.disabled === true || signalHolds(session, right),
					right,
					selected: exercised ? 'protect' : 'allow',
					title: rightTitle(session, text, control, right),
				};
			})
		);
};

/**
 * The options' category rows, rights rows and remaining links for an
 * envelope.
 *
 * @param session - The session.
 * @param envelope - The envelope the options show.
 * @param context - Staged values, the wording and the pending lifts.
 * @returns The panel.
 */
export const sessionPanel = function sessionPanel(
	session: ConsentSession,
	envelope: Envelope,
	context: PanelContext & {
		readonly pendingOptBackIns: readonly PendingOptBackInRequest[];
	}
): SessionPanel {
	const { controls } = envelope;
	const purposes = controls
		.filter((control) => control.kind === 'purpose-switch')
		.map((control) => categoryOf(control, controls, context));
	const objections = controls
		.filter((control) => control.kind === 'objection-switch')
		.map((control) => categoryOf(control, controls, context));
	return {
		categories: [
			// The always-on row stands for strictly necessary uses no switch covers.
			...(purposes.length > 0 &&
			!purposes.some((category) => category.key === 'necessary')
				? [alwaysOnRow(context.text)]
				: []),
			...purposes,
			...objections,
		],
		copy: panelCopy(context.text),
		links: controls.filter(
			(control) =>
				control.kind === 'notice-at-collection-link' ||
				control.kind === 'signal-status'
		),
		rights: rightsOf(
			session,
			envelope,
			context.text,
			context.pendingOptBackIns
		),
	};
};

/**
 * A notice's own action on the banner (contract 1's "Do not sell or share"
 * link): its first-layer right link, else a right link it shows elsewhere,
 * else its settings link. `null` for a choice, or a notice with none.
 *
 * @param envelope - The first layer's envelope.
 * @param text - The session's text view.
 * @returns The action.
 */
export const panelNoticeAction = function panelNoticeAction(
	envelope: Envelope,
	text: SessionText | null
): PanelNoticeAction | null {
	if (envelope.firstLayer !== 'notice') {
		return null;
	}
	const rights = envelope.controls.filter(
		(control) => control.kind === 'right-link'
	);
	const right =
		rights.find((control) => control.layer === 'first') ?? rights[0];
	if (right !== undefined) {
		return { control: right, kind: 'right', label: controlLabel(text, right) };
	}
	const settings = envelope.controls.find(
		(control) =>
			control.kind === 'settings-link' &&
			control.layer === 'first' &&
			control.group === 'primary'
	);
	return settings === undefined
		? null
		: {
				control: settings,
				kind: 'settings',
				label: controlLabel(text, settings),
			};
};

/**
 * The banner's Close: the envelope offers it only when the site's
 * presentation asks for it.
 *
 * @param envelope - The first layer's envelope.
 * @returns The control, or `undefined`.
 */
export const panelClose = (envelope: Envelope): EnvelopeControl | undefined =>
	envelope.controls.find(
		(control) => control.kind === 'close' && control.layer === 'first'
	);

/** What pressing a rights row option did. */
export type PanelRightOutcome = 'protect' | 'confirm' | 'cancel' | 'none';

/**
 * A rights row option pressed: Opt out exercises the right at once; Allow
 * on an exercised right starts the two-step lift, whose confirmation the
 * row then shows. The selected option does nothing, except with the
 * confirmation open, which it closes. A right never exercised has no act
 * to record its default Allow.
 *
 * @param session - The session.
 * @param right - The row.
 * @param option - The option pressed.
 * @param press - Records a press with the surface's source and view.
 * @returns What it did.
 */
export const pressPanelRight = function pressPanelRight(
	session: ConsentSession,
	right: PanelRight,
	option: 'protect' | 'allow',
	press: (control: string, options: PressOptions) => void
): PanelRightOutcome {
	if (right.locked) {
		return 'none';
	}
	if (option === right.selected) {
		if (right.confirming === undefined) {
			return 'none';
		}
		session.cancel(right.confirming.requestId);
		return 'cancel';
	}
	if (option === 'protect') {
		press(right.control.id, { right: right.right });
		return 'protect';
	}
	press(right.control.id, { lift: true, right: right.right });
	return 'confirm';
};
