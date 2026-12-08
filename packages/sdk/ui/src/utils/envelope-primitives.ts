/**
 * Contract 2 on the Privacy Choices primitives (impl/sdk.md §4.2, §4.6):
 * the envelope controller's state as the inputs the contract-1 parts take,
 * so every framework draws a contract-2 banner and dialog with the same
 * category group, vendor table, rights row, notice action and inline legal
 * links, and the same DOM, classes and test ids, as contract 1.
 *
 * - purpose switches → category rows, with the always-on row of strictly
 *   necessary uses first;
 * - operation, separate and consent-step switches → the vendor table under
 *   their purpose;
 * - objection switches → category rows of their own (no contract-1 part
 *   lets a person object to one use), first-layer ones too: they show
 *   with the options Customize opens, never on the collapsed first layer;
 * - right links → rights rows with the Opt out / Allow options, the
 *   two-step lift as the row's confirmation;
 * - a notice's first-layer right link, else its settings link → the
 *   notice action that opens the rights in place;
 * - legal links → the inline links, labelled `link.*`, at the URLs the
 *   session or the host gives.
 *
 * Every word is the pack's: control labels, descriptions and notes, and the
 * panel slots (`SURFACE_PANEL_SLOTS`). Acts go through the bound actions
 * the state carries ({@link pressPanelRight}, `actions.toggle`, …).
 */

import { CODE_VENDOR_SWITCH_KIND } from './envelope-controller';
import type {
	SurfaceBoundActions,
	SurfaceRowView,
	SurfaceState,
} from './envelope-controller';
import type {
	SurfaceControl,
	SurfaceLabel,
	SurfaceRow,
	SurfaceText,
} from './envelope-surface';
import { getTextDirection } from './text-direction';

/** Text with the language attributes it needs when it is not in the surface's language (§5.4). */
export interface PanelText {
	readonly text: string;
	/** Set only when the text is in another language than the surface. */
	readonly lang?: string;
	readonly dir?: 'ltr' | 'rtl';
}

/** One line of a category's vendor table: an operation, separate or step switch. */
export interface PanelVendor {
	/** Its key in test ids: the operation for an operation switch, else the control id. */
	readonly key: string;
	readonly control: SurfaceControl;
	readonly name: PanelText;
	/** The purpose column: the row's note (guardian step, lock reason), if any. */
	readonly purpose: PanelText | null;
	/** The vendor's privacy policy, where the session's services give one. */
	readonly policyUrl: string | undefined;
	readonly checked: boolean;
	readonly disabled: boolean;
}

/** One category row: a purpose switch, an objection switch, or the always-on row. */
export interface PanelCategory {
	/** Its key in test ids and `data-category`: the purpose, else the control id. */
	readonly key: string;
	/** `null` for the always-on row, which has no control. */
	readonly control: SurfaceControl | null;
	readonly title: PanelText;
	readonly description: PanelText | null;
	readonly note: PanelText | null;
	readonly alwaysOn: boolean;
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly vendors: readonly PanelVendor[];
}

/** A right as the rights row shows it. */
export interface PanelRight {
	/** Its key in test ids: the right's id. */
	readonly key: string;
	readonly control: SurfaceControl;
	/** The right in a multi-right control; `undefined` for a single one. */
	readonly right: string | undefined;
	readonly title: PanelText;
	/**
	 * What the right is about, under its title: the pack's
	 * `control.<control id>.description`, when it has one. The stock
	 * wording has none, so a pack or the project's wording supplies it.
	 */
	readonly description: PanelText | null;
	/** `protect` once exercised, else `allow`. */
	readonly selected: 'protect' | 'allow';
	/** The other option cannot be chosen (a signal or a lock holds it). */
	readonly locked: boolean;
	readonly note: PanelText | null;
	/** The two-step lift's confirmation is open for this right. */
	readonly confirming: boolean;
	/** Times Allow was pressed again while it was open: the row nudges it. */
	readonly nudges: number;
}

/** The notice's own action: it opens the rights in place (`consent-banner-right-link-opt-out`). */
export interface PanelNoticeAction {
	readonly control: SurfaceControl;
	readonly label: PanelText;
	/** `right`: a first-layer right link; `settings`: the settings link (Customize). */
	readonly kind: 'right' | 'settings';
}

/**
 * The banner's Close: an icon-only × in the container's top corner
 * (inline-end), with `label` (the pack's `control.close`) as its accessible
 * name and no visible text. Pressing it is `banner.actions.close()`.
 */
export interface PanelClose {
	readonly control: SurfaceControl;
	readonly label: PanelText;
}

export type PanelLegalKey = 'privacyPolicy' | 'cookiePolicy';

export interface PanelLegalLink {
	readonly key: PanelLegalKey;
	readonly label: PanelText;
	readonly href: string;
}

/** The vendor table's words for one category, as `resolveVendorTableCopy` gives contract 1. */
export interface PanelVendorCopy {
	readonly trigger: string;
	readonly triggerSuffix: string;
	readonly onCount: string;
	readonly table: string;
	readonly vendorColumn: string;
	readonly purposeColumn: string;
	readonly policyColumn: string;
	readonly switchColumn: string;
	readonly policyLink: (vendor: string) => string;
}

/** The panel's own words, all from the pack. */
export interface PanelCopy {
	readonly alwaysOn: string;
	readonly protect: string;
	readonly allow: string;
	/** The confirmation's question (`confirm.opt-back-in`). */
	readonly confirmTitle: string;
	/** What confirming does (`confirm.opt-back-in.description`). */
	readonly confirmDescription: string;
	/** Allow in the confirmation (`confirm.opt-back-in.yes`). */
	readonly confirmAllow: string;
	/** Cancel in the confirmation (`control.cancel`). */
	readonly confirmCancel: string;
	readonly vendors: (input: {
		category: string;
		count: number;
		onCount: number;
		open: boolean;
	}) => PanelVendorCopy;
}

/**
 * What the contract-1 Privacy Choices parts show for one surface: the
 * prompt's variant, its category rows, rights rows, the notice action and
 * the legal links.
 */
export interface EnvelopePanel {
	/**
	 * The prompt's variant, as contract 1 names it: `notice` for a notice
	 * first layer, `choice` otherwise. On settings, `choice` when they save
	 * staged choices, `notice` for rights alone.
	 */
	readonly variant: 'choice' | 'notice';
	/**
	 * Purpose rows with their vendors, the always-on row first; then
	 * objections, the banner's first-layer ones last. They show with the
	 * options Customize opens.
	 */
	readonly categories: readonly PanelCategory[];
	/** The banner's first-layer objection switches (also in `categories`); they press at once. */
	readonly firstLayerObjections: readonly PanelCategory[];
	readonly rights: readonly PanelRight[];
	/** The notice's action on the banner, or `null`. */
	readonly noticeAction: PanelNoticeAction | null;
	/**
	 * The banner's Close, when the envelope offers one (the site's
	 * presentation asks for it): an icon-only × in the container's top
	 * corner. `null` on settings, and on a banner without it.
	 */
	readonly close: PanelClose | null;
	readonly legalLinks: readonly PanelLegalLink[];
	readonly copy: PanelCopy;
}

/** The URLs the host configured, as `LegalLinks` holds them. */
export type HostLegalLinks = Partial<
	Record<PanelLegalKey, { readonly href?: string } | undefined>
>;

const LEGAL_SLOTS = {
	cookiePolicy: 'link.cookie-policy',
	privacyPolicy: 'link.privacy-policy',
} as const satisfies Record<PanelLegalKey, string>;

const textOf = function textOf(
	label: SurfaceLabel | null | undefined,
	text: SurfaceText
): PanelText {
	if (!label) {
		return { text: '' };
	}
	return label.lang === text.language
		? { text: label.text }
		: { dir: getTextDirection(label.lang), lang: label.lang, text: label.text };
};

const rowText = function rowText(
	value: string | undefined,
	lang: string | undefined,
	text: SurfaceText
): PanelText | null {
	if (value === undefined || value === '') {
		return null;
	}
	return lang === undefined || lang === text.language
		? { text: value }
		: { dir: getTextDirection(lang), lang, text: value };
};

/** The panel's words for `text`. */
export const panelCopy = function panelCopy(text: SurfaceText): PanelCopy {
	return {
		allow: text.panel('right.option.allow'),
		alwaysOn: text.panel('status.always-on'),
		confirmAllow: text.ui('confirm.opt-back-in.yes'),
		confirmCancel: text.ui('control.cancel'),
		confirmDescription: text.panel('confirm.opt-back-in.description'),
		confirmTitle: text.ui('confirm.opt-back-in'),
		protect: text.panel('right.option.protect'),
		vendors: ({ category, count, onCount, open }) => {
			let trigger: string;
			if (open) {
				trigger =
					count === 1
						? text.panel('vendors.hide-one')
						: text.panel('vendors.hide', { count });
			} else {
				trigger =
					count === 1
						? text.panel('vendors.view-one')
						: text.panel('vendors.view', { count });
			}
			return {
				onCount: text.panel('vendors.on-count', { count: onCount }),
				policyColumn: text.panel('vendors.column.policy'),
				policyLink: (vendor) => text.panel('vendors.policy', { vendor }),
				purposeColumn: text.panel('vendors.column.purpose'),
				switchColumn: text.panel('vendors.column.switch'),
				table: text.panel('vendors.table', { category }),
				trigger,
				triggerSuffix: text.panel('vendors.for', { category }),
				vendorColumn: text.panel('vendors.column.vendor'),
			};
		},
	};
};

const findRowControl = function findRowControl(
	rows: readonly SurfaceRow[],
	id: string
): SurfaceControl | undefined {
	for (const row of rows) {
		if (row.control.id === id) {
			return row.control;
		}
		if (row.children.length > 0) {
			const nested = findRowControl(row.children, id);
			if (nested) {
				return nested;
			}
		}
	}
	return undefined;
};

const controlOf = (
	state: SurfaceState,
	id: string
): SurfaceControl | undefined =>
	state.envelope?.controls.find((c) => c.id === id) ??
	state.banner?.view.envelope.controls.find((c) => c.id === id) ??
	findRowControl(state.rows, id) ??
	state.necessaryCodeVendors?.find((v) => v.control.id === id)?.control;

const vendorOf = function vendorOf(
	state: SurfaceState,
	row: SurfaceRowView
): PanelVendor | null {
	const control = controlOf(state, row.id);
	if (!control) {
		return null;
	}
	return {
		checked: row.checked,
		control,
		disabled: row.disabled,
		key:
			(control.kind === 'operation-switch' ||
				control.kind === CODE_VENDOR_SWITCH_KIND) &&
			control.operation !== undefined
				? control.operation
				: control.id,
		name: rowText(row.title, row.lang, state.text) ?? { text: '' },
		policyUrl:
			control.operation === undefined
				? undefined
				: state.vendorPolicies[control.operation],
		purpose: rowText(row.note, row.noteLang, state.text),
	};
};

const categoryOf = function categoryOf(
	state: SurfaceState,
	row: SurfaceRowView
): PanelCategory | null {
	const control = controlOf(state, row.id);
	if (!control) {
		return null;
	}
	const [purpose] = control.purposes ?? [];
	return {
		alwaysOn: false,
		checked: row.checked,
		control,
		description: rowText(row.description, row.descriptionLang, state.text),
		disabled: row.disabled,
		key:
			control.kind === 'purpose-switch' && purpose !== undefined
				? purpose
				: control.id,
		note: rowText(row.note, row.noteLang, state.text),
		title: rowText(row.title, row.lang, state.text) ?? { text: '' },
		vendors: row.children
			.map((child) => vendorOf(state, child))
			.filter((v): v is PanelVendor => v !== null),
	};
};

/** The always-on row of strictly necessary uses, as contract 1 shows it first. */
const alwaysOnRow = (state: SurfaceState): PanelCategory => {
	const { text } = state;
	return {
		alwaysOn: true,
		checked: true,
		control: null,
		description: textOf(text.panelOf('necessary.description'), text),
		disabled: true,
		key: 'necessary',
		note: null,
		title: textOf(text.panelOf('necessary.title'), text),
		vendors: (state.necessaryCodeVendors ?? [])
			.map((entry) => vendorOf(state, entry.rowView))
			.filter((v): v is PanelVendor => v !== null),
	};
};

/**
 * The purpose rows, with the always-on row first. The row shows even when
 * the pack has no other purpose rows, so a panel is never empty. A pack
 * that offers a switch for strictly necessary uses (US-CT does) already
 * has that row, so the always-on one would repeat its key.
 */
const withAlwaysOn = (
	purposes: PanelCategory[],
	state: SurfaceState
): PanelCategory[] =>
	purposes.some((p) => p.key === 'necessary')
		? purposes
		: [alwaysOnRow(state), ...purposes];

const objectionRow = function objectionRow(
	state: SurfaceState,
	control: SurfaceControl
): PanelCategory {
	const { text } = state;
	return {
		alwaysOn: false,
		checked: control.value === true,
		control,
		description: null,
		disabled: control.disabled === true,
		key: control.id,
		note: text.noteOf(control) ? textOf(text.noteOf(control), text) : null,
		title: textOf(text.labelOf(control), text),
		vendors: [],
	};
};

/** Every right link of the envelope, one row per right, with its status and confirmation. */
const rightsOf = function rightsOf(state: SurfaceState): PanelRight[] {
	return state.rightEntries.map((entry) => {
		const { control, right } = entry;
		const multi = (control.rights?.length ?? 0) > 1;
		const note = state.text.noteOf(control);
		const confirming =
			state.confirm !== null &&
			state.confirm.control === control.id &&
			(state.confirm.right === undefined || state.confirm.right === right);
		return {
			confirming,
			control,
			description: (() => {
				const own = state.text.slot(`control.${control.id}.description`);
				return own ? textOf(own, state.text) : null;
			})(),
			key: right,
			locked: control.disabled === true,
			note: note ? textOf(note, state.text) : null,
			nudges: confirming ? (state.confirm?.nudges ?? 0) : 0,
			right: multi ? right : undefined,
			selected: entry.exercised ? 'protect' : 'allow',
			title:
				entry.label === state.text.label(control)
					? textOf(state.text.labelOf(control), state.text)
					: { text: entry.label },
		};
	});
};

/**
 * A notice's own action on the banner (contract 1's "Do not sell or share"
 * link): its first-layer right link, else a right link it shows elsewhere
 * (the persistent "Your Privacy Choices"), else its settings link. It opens
 * the rights in place. `null` for a choice, or a notice with none of them.
 */
export const panelNoticeAction = function panelNoticeAction(
	state: SurfaceState
): PanelNoticeAction | null {
	const { banner } = state;
	if (!banner || banner.view.envelope.firstLayer !== 'notice') {
		return null;
	}
	const [right] =
		banner.rights.length > 0
			? banner.rights
			: banner.view.envelope.controls.filter((c) => c.kind === 'right-link');
	if (right) {
		return {
			control: right,
			kind: 'right',
			label: textOf(state.text.labelOf(right), state.text),
		};
	}
	const id = banner.footer.controls.customize;
	const settings = id
		? banner.view.envelope.controls.find((c) => c.id === id)
		: undefined;
	return settings
		? {
				control: settings,
				kind: 'settings',
				label: textOf(state.text.labelOf(settings), state.text),
			}
		: null;
};

/**
 * The banner's Close control with its accessible name, or `null`: the
 * envelope offers Close only when the site's presentation asks for it.
 */
export const panelClose = function panelClose(
	state: SurfaceState
): PanelClose | null {
	const control = state.banner?.close;
	return control
		? { control, label: textOf(state.text.labelOf(control), state.text) }
		: null;
};

/**
 * The legal links `keys` names, labelled from the pack (`link.*`), at the
 * session's URLs (`/init`'s `legalLinks`), else the host's. A link with no
 * URL does not show.
 */
export const panelLegalLinks = function panelLegalLinks(
	state: SurfaceState,
	keys: readonly PanelLegalKey[],
	host: HostLegalLinks | undefined,
	sessionLinks: Readonly<Record<string, string>> = {}
): PanelLegalLink[] {
	return keys.flatMap((key) => {
		const href = sessionLinks[key] ?? host?.[key]?.href;
		return href
			? [
					{
						href,
						key,
						label: textOf(state.text.uiOf(LEGAL_SLOTS[key]), state.text),
					},
				]
			: [];
	});
};

/**
 * The contract-1 parts' inputs for `where`: the banner's first layer and
 * the options it opens in place, or the Privacy Choices dialog.
 */
export const envelopePanel = function envelopePanel(
	state: SurfaceState,
	where: 'banner' | 'dialog',
	options: {
		legalLinks?: readonly PanelLegalKey[];
		hostLegalLinks?: HostLegalLinks;
		sessionLegalLinks?: Readonly<Record<string, string>>;
	} = {}
): EnvelopePanel {
	const { text } = state;
	const purposes: PanelCategory[] = [];
	const objections: PanelCategory[] = [];
	for (const row of state.rowViews) {
		if (row.kind === 'objection-switch') {
			const control = controlOf(state, row.id);
			// The banner adds the first-layer objections it opened with
			// below; the dialog lists every objection.
			if (control && (where === 'dialog' || control.layer === 'settings')) {
				objections.push(objectionRow(state, control));
			}
			continue;
		}
		const category = categoryOf(state, row);
		if (category) {
			purposes.push(category);
		}
	}
	// A first-layer objection shows with the options Customize opens, as
	// the other choices do, never on the collapsed first layer.
	const firstLayerObjections =
		where === 'banner'
			? (state.banner?.objections ?? []).map((c) => objectionRow(state, c))
			: [];
	const categories = [
		...withAlwaysOn(purposes, state),
		...objections,
		...firstLayerObjections,
	];
	const saves = state.settings?.orderedActions.includes('save') === true;
	let variant: EnvelopePanel['variant'] = saves ? 'choice' : 'notice';
	if (where === 'banner') {
		variant =
			state.banner?.view.envelope.firstLayer === 'notice' ? 'notice' : 'choice';
	}
	return {
		categories,
		close: where === 'banner' ? panelClose(state) : null,
		copy: panelCopy(text),
		firstLayerObjections,
		legalLinks: panelLegalLinks(
			state,
			options.legalLinks ?? [],
			options.hostLegalLinks,
			options.sessionLegalLinks
		),
		noticeAction: where === 'banner' ? panelNoticeAction(state) : null,
		rights: rightsOf(state),
		variant,
	};
};

/** The words of a category's vendor sheet, which a phone opens over the dialog. */
export interface PanelVendorSheet {
	/** The sheet's title (`vendors.table`). */
	readonly title: string;
	readonly intro: string;
	/** Its close control's name (`vendors.close`). */
	readonly close: string;
	/** The footer note beside Done (`dialog.sheet-note`). */
	readonly note: string;
}

/**
 * The vendor sheet's words for the category `key` names (a
 * `PanelCategory.key`), as contract 1's phone dialog shows them.
 */
export const panelVendorSheet = function panelVendorSheet(
	state: SurfaceState,
	key: string
): PanelVendorSheet {
	const { text } = state;
	const category =
		envelopePanel(state, 'dialog').categories.find((c) => c.key === key)?.title
			.text ?? '';
	return {
		close: text.panel('vendors.close', { category }),
		intro: text.panel('vendors.sheet-intro'),
		note: text.panel('dialog.sheet-note'),
		title: text.panel('vendors.table', { category }),
	};
};

/**
 * What pressing a rights row option did, for the announcement and the
 * "Saved" cue. `cancel`: the selected option was pressed with the lift's
 * confirmation open, which the caller closes (`controller.cancelOptBackIn()`).
 */
export type PanelRightOutcome = 'protect' | 'confirm' | 'cancel' | 'none';

/** A rights row press and, for an opt-out, whether core recorded it. */
export interface PanelRightPress {
	readonly outcome: PanelRightOutcome;
	/**
	 * For `protect`: settles once core has answered, `true` when the
	 * opt-out was recorded. Announce and show "Saved" only then; a press
	 * core refuses (a stale view) recorded nothing.
	 */
	readonly recorded?: Promise<boolean>;
}

/**
 * A rights row option pressed: Opt out exercises the right at once; Allow
 * on an exercised right starts the two-step lift, whose confirmation the
 * row then shows (§10.7). The selected option does nothing, except with
 * the confirmation open, which it closes as contract 1's row does. A right
 * that was never exercised has no act to record its default Allow.
 */
export const pressPanelRight = function pressPanelRight(
	actions: SurfaceBoundActions,
	right: PanelRight,
	option: 'protect' | 'allow'
): PanelRightPress {
	if (right.locked) {
		return { outcome: 'none' };
	}
	if (option === right.selected) {
		return { outcome: right.confirming ? 'cancel' : 'none' };
	}
	if (option === 'protect') {
		const recorded = async () => {
			const result = await actions.press(
				right.control.id,
				right.right === undefined ? {} : { right: right.right }
			);
			return result.ok;
		};
		return { outcome: 'protect', recorded: recorded() };
	}
	actions.lift(right.control.id, right.right);
	return { outcome: 'confirm' };
};
