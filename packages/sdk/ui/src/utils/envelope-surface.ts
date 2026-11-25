/**
 * Maps a contract-2 envelope (impl/sdk.md §4.1) onto the props the stock
 * surfaces already take: footer action groups in the `PresentationAction`
 * vocabulary, preference rows, persistent links and the Card, Banner or
 * Drawer layout `resolveLayout` decides. Every framework renders from this,
 * so none of them decides policy. Envelope types are structural, so this
 * module needs no engine or session dependency.
 */

import type {
	ConsentContainer,
	ConsentLayoutOptions,
	ResolvedConsentLayout,
} from '@inth/sdk-core';
import {
	PHONE_LAYOUT_MAX_WIDTH,
	resolveLayout,
} from '@inth/sdk-core/surface-state';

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

export type SurfaceContainer = 'bar' | 'card' | 'drawer' | 'sheet';

export interface SurfaceEnvelope {
	readonly firstLayer: 'none' | 'notice' | 'choice';
	readonly container: SurfaceContainer | 'responsive';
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

/** English fallbacks for text the stock UI adds; a slot in the wording wins. */
export const ENGLISH_SURFACE_TEXT = {
	exercised: 'Request honored',
	needsGuardian: 'Needs a parent or guardian',
	privacyLinks: 'Privacy links',
	save: 'Save',
} as const;

/**
 * A readable title for an unlocked control the pack sent no slot for:
 * its purpose, operation or activity in words, never its id.
 */
export const fallbackTitle = function fallbackTitle(
	control: SurfaceControl
): string {
	let name = control.operation ?? control.id.slice(control.id.indexOf(':') + 1);
	if (control.kind === 'purpose-switch') {
		name = control.purposes?.[0] ?? name;
	} else if (control.kind === 'separate-switch' && control.activity) {
		name = control.activity;
	}
	const words = name
		.split(/[/:#@_-]+/u)
		.filter(Boolean)
		.join(' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
};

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
	/** A wording slot, formatted, when the server sent it. */
	slot: (id: string) => SurfaceLabel | null;
	/**
	 * A control's text with its language: its pack slot (the notice slots
	 * for the notice at collection and the settings link, else
	 * `control.<id>`), then a right's locked title. A locked control never
	 * takes `fallback`, so `null` marks its copy missing.
	 */
	labelOf: (control: SurfaceControl, fallback?: string) => SurfaceLabel | null;
	/** {@link SurfaceText.labelOf}'s text, empty when it is missing. */
	label: (control: SurfaceControl, fallback?: string) => string;
}

/** The pack slot a control's label comes from. */
export const slotOf = function slotOf(control: SurfaceControl): string {
	if (control.kind === 'notice-at-collection-link') {
		return NOTICE_SLOTS.noticeAtCollection;
	}
	return control.id === 'links:settings'
		? NOTICE_SLOTS.settingsLink
		: `control.${control.id}`;
};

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
	};
};

export const createSurfaceText = function createSurfaceText(
	source: SurfaceTextSource | null,
	dirOf: (language: string) => 'ltr' | 'rtl' = () => 'ltr'
): SurfaceText {
	const language = source?.language ?? 'en';
	const cache = new Map<string, SurfaceLabel | null>();
	const slot = (id: string): SurfaceLabel | null => {
		if (!cache.has(id)) {
			cache.set(id, source?.slotText(id) ?? null);
		}
		return cache.get(id) ?? null;
	};
	const labelOf = (
		control: SurfaceControl,
		fallback?: string
	): SurfaceLabel | null => {
		const own = slot(slotOf(control));
		if (own !== null) {
			return own;
		}
		const titles = control.titles ?? {};
		const lang =
			titles[language] === undefined ? Object.keys(titles)[0] : language;
		if (lang !== undefined && titles[lang] !== undefined) {
			return { lang, locked: true, text: titles[lang] };
		}
		return control.locked
			? null
			: { lang: language, locked: false, text: fallback ?? control.id };
	};
	return {
		dir: dirOf(language),
		label: (control, fallback) => labelOf(control, fallback)?.text ?? '',
		labelOf,
		language,
		slot,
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
	const pair = (['reject', 'accept'] as const).filter((a) => controls[a]);
	const groups: SurfaceAction[][] = [];
	if (pair.length > 0) {
		groups.push([...pair]);
	}
	for (const a of ['dismiss', 'customize', 'save'] as const) {
		if (controls[a]) {
			groups.push([a]);
		}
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
		(a) => env.controls.find((c) => c.id === controls[a])?.weight === 'equal'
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
	/** Unanswered renders unchecked with `aria-checked="false"` (§4.6). */
	readonly unanswered: boolean;
	readonly disabled: boolean;
	/** A guardian step in the person's own session cannot be pressed (§4.2). */
	readonly needsGuardian: boolean;
	readonly children: readonly SurfaceRow[];
}

const SWITCH_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
	'consent-step',
]);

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
		const needsGuardian =
			control.kind === 'consent-step' && control.actor === 'guardian';
		return {
			checked: staged ?? control.value === true,
			children: (children.get(control.id) ?? []).map(row),
			control,
			disabled: control.disabled === true || needsGuardian,
			needsGuardian,
			unanswered: staged === undefined && control.value === 'unanswered',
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

/** What a host and the pack add to the envelope's container. */
export interface SurfaceLayoutInput {
	/**
	 * The host's prompt presentation (`container`, `edgeStyle`,
	 * `blockUntilChoice`), as under contract 1. A host container replaces
	 * the envelope's, which is the default for installs without one.
	 */
	readonly presentation?: ConsentLayoutOptions;
	/** The pack's `pageBlocking` duty: `forbidden` wins over any request. */
	readonly pageBlocking?: 'forbidden' | 'allowed';
}

/**
 * The Card, Banner or Drawer a contract-2 container renders as (§4.3): a
 * bar is a bottom Banner, a card a Card in the `start` corner, a drawer an
 * `end` Drawer and a sheet a bottom Drawer.
 */
export const layoutContainerOf = function layoutContainerOf(
	container: SurfaceContainer
): ConsentContainer {
	switch (container) {
		case 'bar':
			return { edge: 'bottom', type: 'banner' };
		case 'drawer':
			return { side: 'end', type: 'drawer' };
		case 'sheet':
			return { side: 'bottom', type: 'drawer' };
		default:
			return { position: 'start', type: 'card' };
	}
};

/**
 * The envelope's container for one viewport: its own, or for `responsive`
 * a bar for a notice and a card for a choice, and a sheet on a phone
 * (§4.3).
 */
const envelopeContainerAt = function envelopeContainerAt(
	env: Pick<SurfaceEnvelope, 'container' | 'firstLayer'>,
	viewport: 'desktop' | 'phone'
): SurfaceContainer {
	if (env.container !== 'responsive') {
		return env.container;
	}
	if (viewport === 'phone') {
		return 'sheet';
	}
	return env.firstLayer === 'notice' ? 'bar' : 'card';
};

/**
 * The banner's layout on both viewports, through the same `resolveLayout`
 * contract 1 uses: the host's presentation, else the envelope's container;
 * blocking when the host or the presentation asks and the pack does not
 * forbid it, and only for a choice.
 */
export const resolveSurfaceLayout = function resolveSurfaceLayout(
	env: Pick<SurfaceEnvelope, 'container' | 'firstLayer' | 'blocking'>,
	input: SurfaceLayoutInput = {}
): SurfaceLayout {
	const { presentation } = input;
	const at = (viewport: 'desktop' | 'phone') =>
		resolveLayout({
			blockUntilChoice: presentation?.blockUntilChoice ?? env.blocking,
			blockingConstraint:
				input.pageBlocking === 'forbidden' ? 'forbidden' : 'allowed',
			container:
				presentation?.container ??
				layoutContainerOf(envelopeContainerAt(env, viewport)),
			edgeStyle: presentation?.edgeStyle,
			// Contract 2 has no permission model; the pack's duties decide blocking.
			model: 'opt-in',
			prompt: env.firstLayer === 'notice' ? 'notice' : 'choice',
			viewport,
		});
	return { desktop: at('desktop'), phone: at('phone') };
};

/** The contract-2 container a resolved layout is on screen as, for the act (§4.3, §10.10). */
export const renderedContainerOf = function renderedContainerOf(
	layout: Pick<ResolvedConsentLayout, 'type' | 'placement'>
): SurfaceContainer {
	switch (layout.type) {
		case 'banner':
			return 'bar';
		case 'card':
			return 'card';
		default:
			return layout.placement === 'drawer-start' ||
				layout.placement === 'drawer-end'
				? 'drawer'
				: 'sheet';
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
	if (env.firstLayer !== 'none') {
		out.firstLayer = versions((n) => n.placement === 'first-layer');
	}
	const links = surfaceLinks(env);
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
