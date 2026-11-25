/**
 * Maps a contract-2 envelope (impl/sdk.md §4.1) onto the props the stock
 * surfaces already take: footer action groups in the `PresentationAction`
 * vocabulary, preference rows, persistent links and the container. Every
 * framework renders from this, so none of them decides policy. Types are
 * structural, so this module needs no engine or session dependency.
 */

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

/** Below this viewport width a responsive envelope renders as a sheet. */
export const SHEET_BELOW_PX = 640;

/** English fallbacks for text the stock UI adds; a slot in the wording wins. */
export const ENGLISH_SURFACE_TEXT = {
	exercised: 'Request honored',
	needsGuardian: 'Needs a parent or guardian',
	save: 'Save',
} as const;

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
}

export interface SurfaceText {
	readonly language: string;
	/** A wording slot, when the server sent it. */
	slot: (id: string) => SurfaceLabel | null;
	/**
	 * A control's label: its `control.<id>` slot, then a right's title in
	 * the current language. A locked control never takes `fallback`: with
	 * no pack text its label is empty.
	 */
	label: (control: SurfaceControl, fallback?: string) => string;
}

export const createSurfaceText = function createSurfaceText(
	wording: SurfaceWording | null | undefined
): SurfaceText {
	const language = wording?.language ?? 'en';
	const slots = new Map<string, SurfaceLabel>();
	for (const [id, text, locked, lang] of wording?.slots ?? []) {
		slots.set(id, { lang, locked, text });
	}
	const slot = (id: string) => slots.get(id) ?? null;
	return {
		label(control, fallback) {
			const own = slot(`control.${control.id}`)?.text;
			if (own !== undefined) {
				return own;
			}
			const titles = control.titles ?? {};
			const title = titles[language] ?? Object.values(titles)[0];
			if (title !== undefined) {
				return title;
			}
			// Locked text comes from the pack only; empty marks it missing.
			return control.locked ? '' : (fallback ?? control.id);
		},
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
	return {
		actionGroups: groups,
		controls,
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

/**
 * The container to render: the envelope's, or for `responsive` a bar for a
 * notice, a card for a choice and a sheet under 640 px (§4.3).
 */
export const resolveSurfaceContainer = function resolveSurfaceContainer(
	env: Pick<SurfaceEnvelope, 'container' | 'firstLayer'>,
	viewportWidth: number
): SurfaceContainer {
	if (env.container !== 'responsive') {
		return env.container;
	}
	if (viewportWidth < SHEET_BELOW_PX) {
		return 'sheet';
	}
	return env.firstLayer === 'notice' ? 'bar' : 'card';
};

/**
 * The existing prompt layout a container renders with: a sheet is a
 * full-width bottom bar, a card the floating card and a drawer the docked
 * corner widget.
 */
export const containerLayout = function containerLayout(
	container: SurfaceContainer
): {
	variant: 'bar' | 'floating' | 'widget';
	position: 'bottom' | 'bottom-left' | 'bottom-right';
} {
	switch (container) {
		case 'card':
			return { position: 'bottom-left', variant: 'floating' };
		case 'drawer':
			return { position: 'bottom-right', variant: 'widget' };
		default:
			return { position: 'bottom', variant: 'bar' };
	}
};

/**
 * Notice ids a visible surface delivers (§4.6): the first layer delivers
 * the first-layer notices it shows; a visible persistent link delivers the
 * persistent-link notices.
 */
export const deliveredBy = function deliveredBy(
	env: SurfaceEnvelope,
	notices: readonly SurfaceNotice[],
	surface: 'first-layer' | 'persistent-link'
): string[] {
	const shown = new Set(env.notices);
	return notices
		.filter((n) => shown.has(n.version) && n.placement === surface)
		.map((n) => n.id);
};

/**
 * `links:settings` delivers its notice and the objection route of each
 * site operation the notice discloses (§4.6).
 */
export const settingsLinkDeliveries = function settingsLinkDeliveries(
	env: SurfaceEnvelope,
	notices: readonly SurfaceNotice[]
): string[] {
	const link = env.controls.find((c) => c.id === 'links:settings')?.notice;
	const notice = link && notices.find((n) => n.id === link.id);
	if (!notice) {
		return [];
	}
	const objectable = new Set(
		env.controls
			.filter((c) => c.kind === 'objection-switch')
			.map((c) => c.operation)
	);
	return [
		notice.id,
		...notice.operations
			.filter((o) => objectable.has(o))
			.map((o) => `operation:${o}`),
	];
};
