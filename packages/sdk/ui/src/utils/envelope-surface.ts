/**
 * Maps a contract-2 envelope (impl/sdk.md §4.1) onto the props the stock
 * surfaces already take: footer action groups in the `PresentationAction`
 * vocabulary, preference rows, persistent links and the Card, Banner or
 * Drawer layout `resolveLayout` decides. Every framework renders from this,
 * so none of them decides policy. Envelope types are structural, so this
 * module needs no engine or session dependency.
 */

import type {
	BannerEdge,
	CardPosition,
	ConsentEdgeStyle,
	DrawerSide,
	ResolvedConsentLayout,
} from '@inth/sdk-core';
import {
	PHONE_LAYOUT_MAX_WIDTH,
	resolveLayout,
} from '@inth/sdk-core/surface-state';

import {
	controlDescriptionSlot,
	controlLabelSlot,
	controlNoteSlot,
	fallbackEnglishSlot,
} from './surface-slots';
import type { SurfacePanelSlot, SurfaceSlot } from './surface-slots';

/** The envelope control fields the stock surfaces read. */
export interface SurfaceControl {
	readonly id: string;
	readonly kind: string;
	readonly layer: 'first' | 'settings';
	readonly group: string;
	readonly weight?: 'equal';
	readonly required: boolean;
	readonly locked: boolean;
	/** The revision of the view the envelope was built for. */
	readonly viewRevision?: string;
	readonly value?: boolean | 'unanswered';
	readonly preselected?: boolean;
	readonly disabled?: boolean;
	readonly lockReason?: string;
	readonly parent?: string;
	readonly purposes?: readonly string[];
	readonly operation?: string;
	readonly vendor?: string | null;
	readonly activity?: string;
	readonly actor?: string;
	readonly rights?: readonly string[];
	readonly exercised?: readonly string[];
	readonly titles?: Readonly<Record<string, string>>;
	readonly icon?: string;
	readonly alternativeGroup?: string;
	readonly notice?: { readonly id: string; readonly version: string };
}

/**
 * The site's container (project `presentation`, §4.3), every field set: the
 * `container` `resolveLayout` takes. It is also what an act records as on
 * screen, after the phone and blocking fallbacks.
 */
export type SurfaceContainer =
	| { readonly type: 'card'; readonly position: CardPosition }
	| { readonly type: 'banner'; readonly edge: BannerEdge }
	| { readonly type: 'pill'; readonly edge: BannerEdge }
	| { readonly type: 'drawer'; readonly side: DrawerSide };

/** The layout when an envelope names none: a Card in the start corner. */
export const DEFAULT_SURFACE_CONTAINER: SurfaceContainer = Object.freeze({
	position: 'start',
	type: 'card',
});

export interface SurfaceEnvelope {
	readonly firstLayer: 'none' | 'notice' | 'choice';
	/** The site's container; the host's `container` prop does not replace it. */
	readonly container: SurfaceContainer;
	/** The site's edge style; absent means `inset`. */
	readonly edgeStyle?: ConsentEdgeStyle;
	/** `pageBlocking` allowed and chosen by presentation. */
	readonly blocking?: boolean;
	readonly rejectOnFirstLayer: boolean;
	readonly equalProminence: boolean;
	readonly controls: readonly SurfaceControl[];
	readonly notices: readonly string[];
	readonly hash: string;
}

/** `/init` wording: `[slot, text, locked, lang]` rows for one language. */
export interface SurfaceWording {
	readonly language: string;
	readonly slots: readonly (readonly [string, string, boolean, string])[];
}

/** Where the stock UI reads wording: the session's formatter, in one language. */
export interface SurfaceTextSource {
	readonly language: string;
	/** A slot formatted with the variables acts record, or `null`. */
	slotText: (slot: string) => SurfaceLabel | null;
	/**
	 * A slot's raw template, for the panel slots whose variables the
	 * surface fills itself (`SURFACE_PANEL_SLOTS`), or `null`.
	 */
	template?: (slot: string) => SurfaceLabel | null;
}

/** The pack's slots for the notices the stock surfaces carry (§10.4). */
export const NOTICE_SLOTS = {
	firstLayerBody: 'firstLayer.body',
	firstLayerTitle: 'firstLayer.title',
	noticeAtCollection: 'noticeAtCollection.title',
	settingsLink: 'settingsLink.label',
} as const;

/** A notice as the policy lists it. */
export interface SurfaceNotice {
	readonly id: string;
	readonly version: string;
	readonly placement: 'first-layer' | 'persistent-link';
	readonly operations: readonly string[];
}

/** Same strings as `PresentationAction`, so the footers render unchanged. */
export type SurfaceAction =
	| 'accept'
	| 'reject'
	| 'customize'
	| 'dismiss'
	| 'save';

/** The control a synthesized Save button stands for; `session.save()` commits it. */
export const SAVE_CONTROL = 'save';

/** The synthesized settings Accept all control used once the first layer is answered. */
export const ACCEPT_ALL_CONTROL = 'accept-all';

/** The synthesized settings Reject all control used once the first layer is answered. */
export const REJECT_ALL_CONTROL = 'reject-all';

const ACTION_KINDS: Readonly<Record<string, SurfaceAction>> = {
	'accept-all': 'accept',
	acknowledge: 'dismiss',
	'reject-all': 'reject',
	'settings-link': 'customize',
};

export interface SurfaceLabel {
	readonly text: string;
	/** The text's own language, for locked legal text kept in its original (§5.4). */
	readonly lang: string;
	readonly locked: boolean;
	/** Text code put in place of the pack's; acts do not carry it yet, so it delivers nothing. */
	readonly code?: boolean;
}

export interface SurfaceText {
	readonly language: string;
	readonly dir: 'ltr' | 'rtl';
	/** A wording slot, formatted, when the server sent it; `null` otherwise. */
	slot: (id: string) => SurfaceLabel | null;
	/**
	 * A named stock-UI slot (`SURFACE_SLOTS`) with its language. The pack is
	 * the only source: a slot it did not send is reported as a development
	 * error and renders as empty text, never as SDK copy.
	 */
	uiOf: (id: SurfaceSlot) => SurfaceLabel;
	/** {@link SurfaceText.uiOf}'s text. */
	ui: (id: SurfaceSlot) => string;
	/**
	 * A control's label with its language: its pack slot
	 * (`controlLabelSlot`), then a right's locked title. `null` when the
	 * pack sent neither, which is reported as a development error.
	 *
	 * @param _fallback - Ignored: contract 2 shows no SDK copy. Kept so
	 *   older callers still compile.
	 */
	labelOf: (control: SurfaceControl, _fallback?: string) => SurfaceLabel | null;
	/** {@link SurfaceText.labelOf}'s text, empty when it is missing. */
	label: (control: SurfaceControl, _fallback?: string) => string;
	/**
	 * A persistent link's label with its language: the control's own label,
	 * as {@link SurfaceText.labelOf}. A right link reads its locked title,
	 * such as "Do Not Sell or Share My Personal Information", even with the
	 * California privacy options icon. "Your Privacy Choices" is the
	 * Alternative Opt-out Link's title (Cal. Code Regs. tit. 11 § 7015), and
	 * that link must offer the right to limit as well as the sale/share
	 * opt-out, so a right shows it only when its pack titles it so.
	 */
	persistentLinkLabelOf: (control: SurfaceControl) => SurfaceLabel | null;
	/** {@link SurfaceText.persistentLinkLabelOf}'s text, empty when it is missing. */
	persistentLinkLabel: (control: SurfaceControl) => string;
	/** A purpose switch's description (`controlDescriptionSlot`); `null` for other controls. */
	descriptionOf: (control: SurfaceControl) => SurfaceLabel | null;
	/** The note under a row (`controlNoteSlot`): guardian step or why it is locked. */
	noteOf: (control: SurfaceControl) => SurfaceLabel | null;
	/**
	 * A Privacy Choices panel slot (`SURFACE_PANEL_SLOTS`), each `{name}` in
	 * its template filled from `variables`. Like {@link SurfaceText.uiOf}, a
	 * slot the pack did not send is reported and renders as empty text.
	 */
	panelOf: (
		id: SurfacePanelSlot,
		variables?: Readonly<Record<string, string | number>>
	) => SurfaceLabel;
	/** {@link SurfaceText.panelOf}'s text. */
	panel: (
		id: SurfacePanelSlot,
		variables?: Readonly<Record<string, string | number>>
	) => string;
}

/**
 * `template` with each `{name}` replaced by its variable, and the ICU
 * escapes (`''`, `'{'`) read as the characters they quote. A variable the
 * caller did not give stays as written.
 */
export const fillTemplate = function fillTemplate(
	template: string,
	variables: Readonly<Record<string, string | number>> = {}
): string {
	return template.replaceAll(
		/'(?<quoted>[{}])'|''|\{\s*(?<name>\w+)\s*\}/gu,
		(match, ...rest: unknown[]) => {
			const groups = rest.at(-1) as { quoted?: string; name?: string };
			if (groups.quoted !== undefined) {
				return groups.quoted;
			}
			if (groups.name === undefined) {
				return "'";
			}
			return Object.hasOwn(variables, groups.name)
				? String(variables[groups.name])
				: match;
		}
	);
};

/** The pack slot a control's label comes from (`controlLabelSlot`). */
export const slotOf = controlLabelSlot;

/**
 * Whether code may not replace `control`'s text: the envelope locks the
 * control, or its pack slot or right title is locked (§4.2, §5.3). Every
 * wrapper decides by this one rule.
 */
export const isLocked = (control: SurfaceControl, text: SurfaceText): boolean =>
	control.locked || text.labelOf(control)?.locked === true;

/** The source for raw `/init` wording, for callers without a session formatter. */
export const wordingSource = function wordingSource(
	wording: SurfaceWording | null | undefined
): SurfaceTextSource {
	const slots = new Map<string, SurfaceLabel>();
	for (const [id, text, locked, lang] of wording?.slots ?? []) {
		slots.set(id, { lang, locked, text });
	}
	return {
		language: wording?.language ?? 'en',
		slotText: (id) => slots.get(id) ?? null,
		template: (id) => slots.get(id) ?? null,
	};
};

/**
 * Surface text over `source`. `onMissing` hears every slot the surface
 * asked for that the pack did not send (a named slot, a control's label,
 * a description or a note), so the caller can report it once.
 */
export const createSurfaceText = function createSurfaceText(
	source: SurfaceTextSource | null,
	dirOf: (language: string) => 'ltr' | 'rtl' = () => 'ltr',
	onMissing: (slot: string) => void = () => undefined
): SurfaceText {
	const language = source?.language ?? 'en';
	const cache = new Map<string, SurfaceLabel | null>();
	const slot = (id: string): SurfaceLabel | null => {
		if (!cache.has(id)) {
			cache.set(id, source?.slotText(id) ?? null);
		}
		return cache.get(id) ?? null;
	};
	const fallbackOf = (id: string): SurfaceLabel | null => {
		const text = fallbackEnglishSlot(id);
		return text === undefined
			? null
			: { code: true, lang: 'en', locked: false, text };
	};
	const required = (id: string): SurfaceLabel | null => {
		const own = slot(id);
		if (own === null) {
			onMissing(id);
		}
		return own;
	};
	const uiOf = (id: SurfaceSlot): SurfaceLabel =>
		required(id) ??
		fallbackOf(id) ?? { lang: language, locked: false, text: '' };
	const titleOf = (control: SurfaceControl): SurfaceLabel | null => {
		const titles = control.titles ?? {};
		const lang =
			titles[language] === undefined ? Object.keys(titles)[0] : language;
		return lang !== undefined && titles[lang] !== undefined
			? { lang, locked: true, text: titles[lang] }
			: null;
	};
	const labelOf = (control: SurfaceControl): SurfaceLabel | null => {
		const id = slotOf(control);
		const own = slot(id);
		if (own !== null) {
			return own;
		}
		const title = titleOf(control);
		if (title !== null) {
			return title;
		}
		onMissing(id);
		return fallbackOf(id);
	};
	// A slot the pack sent empty reads as the right's title, as the first
	// paint reads it, so the link keeps its label through hydration.
	const persistentLinkLabelOf = (
		control: SurfaceControl
	): SurfaceLabel | null => {
		const own = labelOf(control);
		return own !== null && own.text === '' ? (titleOf(control) ?? own) : own;
	};
	const optional = (id: string | null): SurfaceLabel | null => {
		if (id === null) {
			return null;
		}
		return required(id) ?? fallbackOf(id);
	};
	const panelOf = (
		id: SurfacePanelSlot,
		variables?: Readonly<Record<string, string | number>>
	): SurfaceLabel => {
		const raw = source?.template?.(id) ?? null;
		if (raw === null) {
			onMissing(id);
			const fallback = fallbackOf(id);
			return fallback
				? { ...fallback, text: fillTemplate(fallback.text, variables) }
				: { lang: language, locked: false, text: '' };
		}
		return { ...raw, text: fillTemplate(raw.text, variables) };
	};
	return {
		descriptionOf: (control) => optional(controlDescriptionSlot(control)),
		dir: dirOf(language),
		label: (control) => labelOf(control)?.text ?? '',
		labelOf,
		language,
		noteOf: (control) => optional(controlNoteSlot(control)),
		panel: (id, variables) => panelOf(id, variables).text,
		panelOf,
		persistentLinkLabel: (control) =>
			persistentLinkLabelOf(control)?.text ?? '',
		persistentLinkLabelOf,
		slot,
		ui: (id) => uiOf(id).text,
		uiOf,
	};
};

export interface SurfaceActions {
	readonly actionGroups: SurfaceAction[][];
	readonly orderedActions: SurfaceAction[];
	readonly primaryActions: SurfaceAction[];
	/** The envelope control each action presses. */
	readonly controls: Partial<Record<SurfaceAction, string>>;
	/**
	 * Actions of a `weight: 'equal'` group (§4.6 equal weight): they render
	 * with one style and one sizing rule, whatever a theme sets per action.
	 */
	readonly equal: SurfaceAction[];
}

const hasConsentSwitches = (env: SurfaceEnvelope): boolean =>
	env.controls.some(
		(c) =>
			(c.kind === 'purpose-switch' || c.kind === 'operation-switch') &&
			c.disabled !== true
	);

const groupsOf = function groupsOf(
	env: SurfaceEnvelope,
	layer: 'first' | 'settings'
): {
	groups: SurfaceAction[][];
	controls: Partial<Record<SurfaceAction, string>>;
} {
	const controls: Partial<Record<SurfaceAction, string>> = {};
	for (const c of env.controls) {
		const action = ACTION_KINDS[c.kind];
		// Only the primary-group settings link opens settings from a footer;
		// `links:settings` is the persistent trigger.
		if (
			action === undefined ||
			(action === 'customize' && c.group !== 'primary')
		) {
			continue;
		}
		if (
			layer === 'settings'
				? action !== 'customize' && action !== 'dismiss'
				: c.layer === 'first'
		) {
			controls[action] = c.id;
		}
	}
	if (
		layer === 'settings' &&
		env.controls.some(
			(c) => c.layer === 'settings' && c.kind.endsWith('-switch')
		)
	) {
		controls.save = SAVE_CONTROL;
	}
	if (layer === 'settings' && hasConsentSwitches(env)) {
		controls.accept ??= ACCEPT_ALL_CONTROL;
		controls.reject ??= REJECT_ALL_CONTROL;
	}
	// Customize (first layer) or Save (settings) leads on its own, then
	// reject and accept together, then dismiss. Both layers keep the pair at
	// the end, so it does not swap sides when Customize opens. A policy never
	// sets the order.
	const pair = (['reject', 'accept'] as const).filter((a) => controls[a]);
	const groups: SurfaceAction[][] = [];
	for (const a of ['customize', 'save'] as const) {
		if (controls[a]) {
			groups.push([a]);
		}
	}
	if (pair.length > 0) {
		groups.push([...pair]);
	}
	if (controls.dismiss) {
		groups.push(['dismiss']);
	}
	return { controls, groups };
};

/** Footer actions for the banner (`first`) or settings (`settings`). */
export const surfaceActions = function surfaceActions(
	env: SurfaceEnvelope,
	layer: 'first' | 'settings'
): SurfaceActions {
	const { controls, groups } = groupsOf(env, layer);
	const orderedActions = groups.flat();
	// Reject and accept stay neutral together; the lone other action leads.
	const lead =
		layer === 'first'
			? (['customize', 'dismiss'] as const)
			: (['save'] as const);
	const primary = lead.find((a) => orderedActions.includes(a));
	const equal = orderedActions.filter(
		(a) =>
			env.controls.find((c) => c.id === controls[a])?.weight === 'equal' ||
			(layer === 'settings' &&
				env.equalProminence &&
				(a === 'accept' || a === 'reject'))
	);
	return {
		actionGroups: groups,
		controls,
		equal: equal.length > 1 ? equal : [],
		orderedActions,
		primaryActions: primary ? [primary] : [],
	};
};

export interface SurfaceRow {
	readonly control: SurfaceControl;
	readonly checked: boolean;
	/** True while the switch has no saved decision and no staged draft edit. */
	readonly unanswered: boolean;
	readonly disabled: boolean;
	/** A guardian step in the person's own session cannot be pressed (§4.2). */
	readonly needsGuardian: boolean;
	readonly children: readonly SurfaceRow[];
}

/** Whether a switch renders checked before any staged draft edit. */
export const controlInitiallyChecked = (control: SurfaceControl): boolean =>
	control.value === true ||
	(control.value === 'unanswered' && control.preselected === true);

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
]);

const deriveRowChecked = function deriveRowChecked(
	control: SurfaceControl,
	nested: readonly SurfaceRow[],
	effectiveStaged: boolean | undefined
): boolean {
	const operationChildren = nested.filter(
		(r) => r.control.kind === 'operation-switch'
	);
	const enabledChildren = operationChildren.filter((r) => !r.disabled);
	const effectiveChildren =
		enabledChildren.length > 0 ? enabledChildren : operationChildren;
	const hasOps =
		control.kind === 'purpose-switch' && effectiveChildren.length > 0;
	const allOpsOn = hasOps && effectiveChildren.every((r) => r.checked);
	const allOpsOff = hasOps && effectiveChildren.every((r) => !r.checked);
	if (effectiveStaged === undefined) {
		if (!hasOps) {
			return controlInitiallyChecked(control);
		}
		return allOpsOn;
	}
	if (hasOps && effectiveStaged && allOpsOff) {
		return false;
	}
	return effectiveStaged;
};

/**
 * Purpose rows with their nested operation, separate and consent-step rows,
 * in envelope order. `draft` holds values staged with `session.set`.
 */
export const surfaceRows = function surfaceRows(
	env: SurfaceEnvelope,
	draft?: ReadonlyMap<string, boolean>
): SurfaceRow[] {
	const switches = env.controls.filter((c) => SWITCH_KINDS.has(c.kind));
	const children = new Map<string, SurfaceControl[]>();
	for (const c of switches) {
		if (c.parent !== undefined) {
			children.set(c.parent, [...(children.get(c.parent) ?? []), c]);
		}
	}
	const row = (control: SurfaceControl): SurfaceRow => {
		const staged = draft?.get(control.id);
		const parentStaged =
			control.kind === 'operation-switch' &&
			control.disabled !== true &&
			control.parent !== undefined
				? draft?.get(control.parent)
				: undefined;
		const effectiveStaged = staged ?? parentStaged;
		const needsGuardian =
			control.kind === 'consent-step' && control.actor === 'guardian';
		const nested = (children.get(control.id) ?? []).map(row);
		return {
			checked: deriveRowChecked(control, nested, effectiveStaged),
			children: nested,
			control,
			disabled: control.disabled === true || needsGuardian,
			needsGuardian,
			unanswered:
				effectiveStaged === undefined && control.value === 'unanswered',
		};
	};
	return switches.filter((c) => c.kind === 'purpose-switch').map(row);
};

export interface SurfaceLinks {
	/** `links:settings`: the persistent settings trigger carrying a notice (§4.2). */
	readonly settings: SurfaceControl | undefined;
	readonly rights: readonly SurfaceControl[];
	readonly noticeAtCollection: SurfaceControl | undefined;
	readonly signalStatus: SurfaceControl | undefined;
	readonly close: SurfaceControl | undefined;
	readonly objections: readonly SurfaceControl[];
}

export const surfaceLinks = function surfaceLinks(
	env: SurfaceEnvelope
): SurfaceLinks {
	const of = (kind: string) => env.controls.filter((c) => c.kind === kind);
	return {
		close: of('close')[0],
		noticeAtCollection: of('notice-at-collection-link')[0],
		objections: of('objection-switch'),
		rights: of('right-link'),
		settings: env.controls.find((c) => c.id === 'links:settings'),
		signalStatus: of('signal-status')[0],
	};
};

/** Whether a right link shows as exercised in the current scope (§4.2). */
export const rightExercised = (control: SurfaceControl): boolean =>
	(control.exercised?.length ?? 0) > 0;

/** The layout for each viewport, as the new `ConsentBanner` takes it (`container`). */
export interface SurfaceLayout {
	readonly desktop: ResolvedConsentLayout;
	readonly phone: ResolvedConsentLayout;
}

/** What the resolved policy adds to the envelope's container. */
export interface SurfaceLayoutInput {
	/** The policy's `pageBlocking` duty: only `'allowed'` permits blocking; `'forbidden'` or absent forbids it. */
	readonly pageBlocking?: 'forbidden' | 'allowed';
	/** Whether the resolved policy carries the `iab-tcf` adapter. */
	readonly iab?: boolean;
}

/**
 * The banner's layout on both viewports, through the same `resolveLayout`
 * contract 1 uses, from the envelope's container, edge style and blocking
 * (the site's project config, §4.3). `resolveLayout` places it for a phone.
 * The envelope's `blocking` decides page blocking within the policy's limits.
 */
export const resolveSurfaceLayout = function resolveSurfaceLayout(
	env: Pick<
		SurfaceEnvelope,
		'container' | 'edgeStyle' | 'firstLayer' | 'blocking'
	>,
	input: SurfaceLayoutInput = {}
): SurfaceLayout {
	const at = (viewport: 'desktop' | 'phone') =>
		resolveLayout({
			blockUntilChoice: env.blocking,
			blockingConstraint:
				input.pageBlocking === 'allowed' ? 'allowed' : 'forbidden',
			container: env.container ?? DEFAULT_SURFACE_CONTAINER,
			edgeStyle: env.edgeStyle,
			// Contract 2 has no permission model; the policy's settings decide blocking.
			model: input.iab ? 'iab' : 'opt-in',
			prompt: env.firstLayer === 'notice' ? 'notice' : 'choice',
			viewport,
		});
	return { desktop: at('desktop'), phone: at('phone') };
};

/**
 * The container a resolved layout is on screen as, for the act (§4.3,
 * §10.10): the site's container after `resolveLayout`'s phone and
 * blocking fallbacks, in the envelope's own shape.
 */
export const renderedContainerOf = function renderedContainerOf(
	layout: Pick<ResolvedConsentLayout, 'placement'>
): SurfaceContainer {
	const [type, where] = layout.placement.split('-') as [string, string];
	switch (type) {
		case 'banner':
			return { edge: where as BannerEdge, type: 'banner' };
		case 'pill':
			return { edge: where as BannerEdge, type: 'pill' };
		case 'drawer':
			return { side: where as DrawerSide, type: 'drawer' };
		default:
			return { position: where as CardPosition, type: 'card' };
	}
};

/** Whether `width` renders the phone layout, as `PHONE_LAYOUT_QUERY` does. */
export const isPhoneWidth = (width: number): boolean =>
	width <= PHONE_LAYOUT_MAX_WIDTH;

/**
 * The element that carries notices or objection routes: the first layer's
 * notice text, the notice-at-collection link, the settings link, or a
 * first-layer objection switch (`objection:<control id>`).
 */
export type CarrierId =
	| 'firstLayer'
	| 'noticeAtCollection'
	| 'settingsLink'
	| `objection:${string}`;

const SETTINGS_LINK_NOTICE = '@settings-link';

/** Matches a URL scheme prefix such as `https:` or `javascript:`. */
const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/iu;

const stripAsciiControls = function stripAsciiControls(value: string): string {
	let result = '';
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code >= 0x20 && code !== 0x7f) {
			result += value[i];
		}
	}
	return result;
};

/**
 * Resolves the first safe Notice at Collection URL from `candidates`.
 * Trims strings, skips empty values and bare `#`, and allows only `http:`,
 * `https:`, safe relative paths (`privacy#notice`, `/privacy`, `./notice`,
 * `?section=notice`), or non-empty `#fragment` anchors — rejecting
 * `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and `/\`.
 */
export const resolveSafeNoticeHref = function resolveSafeNoticeHref(
	...candidates: readonly (string | null | undefined)[]
): string {
	for (const candidate of candidates) {
		const trimmed = candidate?.trim();
		if (!trimmed || trimmed === '#') {
			continue;
		}
		const normalized = stripAsciiControls(trimmed);
		if (
			!normalized ||
			normalized === '#' ||
			normalized.startsWith('//') ||
			normalized.startsWith('/\\') ||
			normalized.startsWith('\\')
		) {
			continue;
		}
		if (URL_SCHEME_PATTERN.test(normalized)) {
			try {
				const parsed = new URL(normalized);
				if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
					return trimmed;
				}
			} catch {
				// Skip malformed URLs.
			}
			continue;
		}
		return trimmed;
	}
	return '#';
};

/**
 * What each carrier delivers once it is visible (§4.6, §10.4): the notice
 * versions it renders, as `markDelivered` takes them, and the objection
 * routes (`operation:<key>`). Only versions the envelope shows count.
 */
export const carrierTargets = function carrierTargets(
	env: SurfaceEnvelope,
	notices: readonly SurfaceNotice[]
): Partial<Record<CarrierId, readonly string[]>> {
	const shown = new Set(env.notices);
	const versions = (keep: (n: SurfaceNotice) => boolean) =>
		notices
			.filter((n) => shown.has(n.version) && keep(n))
			.map((n) => n.version);
	const out: Partial<Record<CarrierId, readonly string[]>> = {};
	const links = surfaceLinks(env);
	if (env.firstLayer !== 'none') {
		const firstNotices = notices.filter(
			(n) => shown.has(n.version) && n.placement === 'first-layer'
		);
		const hasPrimarySettings = env.controls.some(
			(c) =>
				c.kind === 'settings-link' &&
				c.layer === 'first' &&
				c.group === 'primary'
		);
		const settingsObjections = new Set(
			links.objections
				.filter((c) => c.layer === 'settings' && c.operation !== undefined)
				.map((c) => c.operation)
		);
		const routes =
			env.firstLayer === 'notice' && hasPrimarySettings
				? [
						...new Set(
							firstNotices.flatMap((n) =>
								n.operations.filter((o) => settingsObjections.has(o))
							)
						),
					].map((o) => `operation:${o}`)
				: [];
		out.firstLayer = [...firstNotices.map((n) => n.version), ...routes];
	}
	if (links.noticeAtCollection) {
		// The link delivers its own notice: the one it names, else the notices at collection.
		const own = links.noticeAtCollection.notice;
		out.noticeAtCollection = versions((n) =>
			own
				? n.id === own.id && n.version === own.version
				: n.placement === 'persistent-link' && n.id !== SETTINGS_LINK_NOTICE
		);
	}
	const carried = links.settings?.notice;
	if (carried) {
		const notice = notices.find((n) => n.version === carried.version);
		const objectable = new Set(links.objections.map((c) => c.operation));
		out.settingsLink = [
			...(shown.has(carried.version) ? [carried.version] : []),
			...(notice?.operations ?? [])
				.filter((o) => objectable.has(o))
				.map((o) => `operation:${o}`),
		];
	}
	for (const c of links.objections) {
		if (c.layer === 'first' && c.operation !== undefined) {
			out[`objection:${c.id}`] = [`operation:${c.operation}`];
		}
	}
	return out;
};
