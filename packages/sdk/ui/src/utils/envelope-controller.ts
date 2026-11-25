/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2–§4.6): the banner's once-per-page lifecycle, the
 * settings draft and the view it was made in, press routing, rights and
 * their two-step lift, persistent links, labelled rows, deliveries and
 * render-check binding. `getState()` is a pure projection of the session
 * and the controller's own state; timers, visibility and the viewport go
 * through a {@link SurfaceAdapter}. Frameworks wrap it in their own
 * reactivity and render its state, calling the actions each state carries.
 */

import { bindControl, createDomAdapter } from './envelope-binding';
import type { BindingSession, SurfaceAdapter } from './envelope-binding';
import {
	carrierTargets,
	createSurfaceText,
	ENGLISH_SURFACE_TEXT,
	fallbackTitle,
	isPhoneWidth,
	NOTICE_SLOTS,
	renderedContainerOf,
	resolveSurfaceLayout,
	SAVE_CONTROL,
	surfaceActions,
	surfaceLinks,
	surfaceRows,
} from './envelope-surface';
import type {
	CarrierId,
	SurfaceLayout,
	SurfaceLayoutInput,
	SurfaceAction,
	SurfaceActions,
	SurfaceContainer,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
	SurfaceLinks,
	SurfaceNotice,
	SurfaceRow,
	SurfaceText,
	SurfaceWording,
} from './envelope-surface';
import { getTextDirection } from './text-direction';

export type SurfaceSource = 'banner' | 'dialog' | 'widget' | 'custom-ui';

/** A container as a view renders it: `responsive` lets CSS pick, and the act records what was on screen. */
export type SurfaceRendered = SurfaceContainer | 'responsive';

/**
 * What the person saw when they acted (§3.4 rule 3). Every state carries
 * one, and the actions on that state are bound to it, so an action is
 * judged against what was on screen, not against whatever the session
 * holds when the handler runs.
 */
export interface SurfaceView {
	readonly envelope: SurfaceEnvelope;
	/**
	 * `session.capture()` when this view was rendered: what core checks an
	 * expansion against (restrictions since, policy, wording, language and
	 * authority).
	 */
	readonly capture: SurfaceCapture | null;
	/** The revision the envelope was built for. */
	readonly revision: string | undefined;
	readonly policy: string | undefined;
	readonly language: string;
	/** The template set the text came from. */
	readonly wording: string | undefined;
	/** Whose choices the view showed (the session's subject). */
	readonly authority: string | null;
	/** The container this view renders (§4.3); an act records the one on screen. */
	readonly container: SurfaceRendered;
}

/** What core's `session.capture()` returns; the controller only passes it back. */
export interface SurfaceCapture {
	readonly envelope: SurfaceEnvelope;
}

/** What the controller sends with each press. */
export interface SurfacePressOptions {
	source?: SurfaceSource;
	value?: boolean;
	lift?: boolean;
	right?: string;
	/** What the person saw when they chose (§3.4 rule 3). */
	view?: SurfaceCapture;
	/** The container on screen when they chose (§4.3, §10.10). */
	container?: SurfaceContainer;
	/** Epoch ms of a tap made before hydration (§2.5 rule 2). */
	actionAt?: number;
}

export interface SurfaceSaveOptions extends SurfacePressOptions {
	/** The switches the person changed, by control id: the whole save. */
	draft?: ReadonlyMap<string, boolean>;
}

export interface SurfacePressResult {
	ok: boolean;
	reason?: string;
	acts?: readonly { readonly requestId: string }[];
	confirmationRequired?: {
		control: string;
		requestId: string;
		/** When step 2 is no longer accepted, on the session clock. */
		expiresAt: string;
	};
}

/** Formats a wording template; what `session.setWordingFormatter` takes. */
export type SurfaceWordingFormatter = (
	template: string,
	variables: Readonly<Record<string, unknown>>,
	lang: string
) => string;

/** The contract-2 session members the controller uses. */
export interface ControllerSession extends BindingSession {
	readonly envelope: SurfaceEnvelope | null;
	readonly view: {
		readonly wording:
			| (SurfaceWording & { readonly templateSet?: string })
			| null;
		readonly policy: {
			readonly hash?: string;
			readonly notices: readonly SurfaceNotice[];
			/** The pack's `pageBlocking` duty decides whether the banner may block. */
			readonly duties?: { readonly pageBlocking?: 'forbidden' | 'allowed' };
			readonly rights?: readonly {
				readonly id: string;
				readonly placement: readonly string[];
			}[];
		};
		readonly legalLinks: Readonly<Record<string, string>>;
	} | null;
	readonly subjectId?: string;
	/** What the person sees now, to pass with the choice they make in it. */
	capture: () => SurfaceCapture | null;
	/**
	 * Two-step lifts waiting for `confirm`, inside their window on the
	 * session clock (§10.7). The confirmation shows while core lists its
	 * request; core republishes when a window closes.
	 */
	readonly pendingLifts: readonly {
		readonly requestId: string;
		readonly control: string | null;
		readonly right: string;
		readonly expiresAt: string;
	}[];
	/** A wording slot formatted with the variables acts record (§5.1). */
	slotText: (slot: string) => SurfaceLabel | null;
	/** Formats wording with `format` from now on; settings pass the ICU formatter when they open (§2.5). */
	setWordingFormatter?: (format: SurfaceWordingFormatter) => void;
	// Methods, so core's session fits: the `view` sent is always an envelope it published.
	// oxlint-disable-next-line typescript/method-signature-style
	press(
		control: string,
		options?: SurfacePressOptions
	): Promise<SurfacePressResult>;
	// oxlint-disable-next-line typescript/method-signature-style
	save(options?: SurfaceSaveOptions): Promise<SurfacePressResult>;
	// oxlint-disable-next-line typescript/method-signature-style
	acknowledge(options?: {
		source?: SurfaceSource;
		notice?: string;
		/** The view the banner showed, whose notice version is acknowledged. */
		view?: SurfaceCapture;
		container?: SurfaceContainer;
		actionAt?: number;
	}): Promise<SurfacePressResult>;
	dismiss: (
		how: 'close' | 'continue',
		options?: {
			source?: SurfaceSource;
			view?: SurfaceCapture;
			container?: SurfaceContainer;
			actionAt?: number;
		}
	) => Promise<SurfacePressResult>;
	markDelivered: (target: string) => void;
	subscribe: (listener: () => void) => () => void;
	/** Step 2 of the two-step lift `requestId` names (§10.7). */
	confirm: (
		requestId: string,
		options?: { source?: SurfaceSource }
	) => Promise<SurfacePressResult>;
	/** Drops that lift: a later confirm is refused and the next lift starts at step 1. */
	cancel: (requestId: string) => void;
}

/** What opens and closes the framework's settings surface. */
export interface SurfaceHost {
	openSettings: () => void;
	closeSettings: () => void;
}

/** A labelled switch row; objection switches follow the purpose rows. */
export interface SurfaceRowView {
	readonly id: string;
	readonly kind: string;
	readonly title: string;
	readonly lang: string;
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly note: string | undefined;
	readonly children: readonly SurfaceRowView[];
}

/** One entry of a right link: a single right, or one right of an alternative group. */
export interface SurfaceRightEntry {
	readonly control: SurfaceControl;
	readonly right: string;
	readonly label: string;
	readonly exercised: boolean;
}

/** A carrier's deliveries and the copy it waits for. */
export interface SurfaceCarrier {
	/** Notice versions and objection routes it delivers once visible. */
	readonly targets: readonly string[];
	/**
	 * Slots or locked controls with no pack text, or whose text code
	 * replaced; nothing is delivered while any is listed.
	 */
	readonly missing: readonly string[];
}

/**
 * Actions bound to the view and source of the state that carries them.
 * Wrappers call these instead of passing a view back, so a press can never
 * name another view than the one rendered.
 */
export interface SurfaceBoundActions {
	readonly source: SurfaceSource;
	/** A footer action: the banner's on `banner.actions`, settings' on `actions`. */
	act: (action: SurfaceAction, host: SurfaceHost) => void;
	press: (
		control: string,
		options?: { value?: boolean }
	) => Promise<SurfacePressResult>;
	/** A right link's title; an alternative group opens settings, which list each right. */
	pressRight: (control: string, host: SurfaceHost, right?: string) => void;
	/** A settings switch: objection and step switches press at once, others stage in the draft. */
	toggle: (control: string, value: boolean) => void;
	/** "Allow again": a two-step right asks for confirmation first. */
	lift: (control: string, right?: string) => void;
	close: () => void;
	continue: () => void;
	/** The same actions, recorded under `source` (a headless part records `custom-ui`). */
	as: (source: SurfaceSource) => SurfaceBoundActions;
}

/** The banner as it was when it opened; delivery does not change it (§4.3). */
export interface SurfaceBanner {
	readonly view: SurfaceView;
	/** The footer as it opened. */
	readonly footer: SurfaceActions;
	/** Bound to `view` and source `banner`; objection switches press with the current view. */
	readonly actions: SurfaceBoundActions;
	readonly title: SurfaceLabel | null;
	readonly body: SurfaceLabel | null;
	/**
	 * First-layer objection switches and right links, from the current
	 * envelope: an objection or an exercised right shows at once.
	 */
	readonly objections: readonly SurfaceControl[];
	readonly rights: readonly SurfaceControl[];
	readonly close: SurfaceControl | undefined;
	readonly carriers: Partial<Record<CarrierId, SurfaceCarrier>>;
}

/** A lift waiting for its confirmation (§10.7). */
export interface SurfaceConfirm {
	readonly control: string;
	readonly right: string | undefined;
	readonly requestId: string;
	/** Epoch ms of core's deadline on the session clock, for display; core closes the window. */
	readonly deadline: number;
}

export interface SurfaceState {
	readonly envelope: SurfaceEnvelope | null;
	/** The view this state rendered; `actions` are bound to it. */
	readonly view: SurfaceView | null;
	/** Settings actions: bound to `view`, source `dialog`. */
	readonly actions: SurfaceBoundActions;
	readonly text: SurfaceText;
	/** The banner while it is open: from the first time a first layer is due until answered. */
	readonly banner: SurfaceBanner | null;
	/** The banner's footer, `banner?.footer`. */
	readonly first: SurfaceActions | null;
	/** The banner's `firstLayer.title` and `firstLayer.body` text. */
	readonly title: string | undefined;
	readonly description: string | undefined;
	readonly settings: SurfaceActions | null;
	/**
	 * The envelope's container (`responsive` included), for `data-container`.
	 * While the banner is open, `container`, `layout` and `blocking` come
	 * from the view it opened with.
	 */
	readonly container: SurfaceRendered | null;
	/**
	 * The banner's Card, Banner or Drawer on each viewport, as the stock
	 * `ConsentBanner` takes it (`container`): the host's presentation, else
	 * the envelope's container, through `resolveLayout`. Pick `phone` where
	 * `PHONE_LAYOUT_QUERY` matches, as under contract 1.
	 */
	readonly layout: SurfaceLayout | null;
	/** Whether the banner blocks the page on desktop (`layout.desktop.blocking`). */
	readonly blocking: boolean;
	readonly rows: readonly SurfaceRow[];
	readonly rowViews: readonly SurfaceRowView[];
	readonly links: SurfaceLinks | null;
	/**
	 * The links required on every page, whatever surface the host mounts
	 * (§4.2): rights placed as persistent links, the notice at collection,
	 * the signal line and the settings link carrying an objectable notice.
	 * `actions` records source `widget`.
	 */
	readonly persistent: {
		readonly rights: readonly SurfaceControl[];
		readonly noticeAtCollection: SurfaceControl | undefined;
		readonly signalStatus: SurfaceControl | undefined;
		readonly settings: SurfaceControl | undefined;
		readonly actions: SurfaceBoundActions;
		/** The region's accessible name, distinct from the settings link's. */
		readonly label: string;
	};
	/** Each right of an alternative group separately, as settings list them. */
	readonly rightEntries: readonly SurfaceRightEntry[];
	/** Action labels from the wording, when the server sent them. */
	readonly labels: Partial<Record<SurfaceAction, string>>;
	readonly confirm: SurfaceConfirm | null;
	/** Shown after core refused a choice made in a view that has since changed. */
	readonly staleNote: string | undefined;
	/** Persistent carriers; the banner's are on `banner.carriers`. */
	readonly carriers: Partial<Record<CarrierId, SurfaceCarrier>>;
	/** Missing required copy, one line per carrier or locked control. */
	readonly errors: readonly string[];
	readonly noticeHref: string;
	readonly exercisedText: string;
	readonly liftText: string;
	readonly closeText: string;
	readonly confirmText: string;
	readonly confirmYesText: string;
	readonly cancelText: string;
}

export interface SurfaceController {
	getState: () => SurfaceState;
	subscribe: (listener: () => void) => () => void;
	/**
	 * A footer action on the banner (`first`) or in settings. Prefer the
	 * bound `state.banner.actions.act` and `state.actions.act`.
	 */
	act: (
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	press: (
		control: string,
		options?: { source?: SurfaceSource; value?: boolean },
		view?: SurfaceView | null
	) => Promise<SurfacePressResult>;
	pressRight: (
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right?: string,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	lift: (
		control: string,
		right?: string,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	/** Confirms the open lift: step 2 under step 1's request. */
	confirmLift: (source?: SurfaceSource) => Promise<SurfacePressResult>;
	cancelLift: () => void;
	/** Close: `dismiss('close')` with the banner's view. */
	close: (view?: SurfaceView | null, source?: SurfaceSource) => void;
	/** An explicit Continue: `dismiss('continue')` with the banner's view. */
	continue: (view?: SurfaceView | null, source?: SurfaceSource) => void;
	toggle: (
		control: string,
		value: boolean,
		view?: SurfaceView | null,
		source?: SurfaceSource
	) => void;
	/** Escape or Cancel on settings: closes them and drops the draft; nothing is recorded. */
	closeSettings: (host: SurfaceHost) => void;
	/**
	 * Call when the settings surface first opens: loads the ICU wording
	 * formatter with the settings code and hands it to the session (§2.5).
	 */
	settingsOpened: () => void;
	/** Records a tap made on the server-rendered banner before hydration (§2.5 rule 2). */
	replayTap: (
		tap: { action: string; at: number; prompt: string | null },
		host: SurfaceHost
	) => boolean;
	bind: (control: string, element: Element) => () => void;
	/**
	 * Delivers `carrier`'s targets once `element` is visible for a frame,
	 * and watches again whenever what the carrier delivers changes. `code`
	 * marks text code replaced on that element: it delivers nothing.
	 */
	observe: (
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	) => () => void;
	/** The viewport width, for hosts without `matchMedia`; it only decides the container an act records. */
	setViewportWidth: (width: number) => void;
	/**
	 * The host's prompt presentation (`container`, `edgeStyle`,
	 * `blockUntilChoice`), the same props contract 1 takes.
	 */
	setPresentation: (presentation: SurfaceLayoutInput['presentation']) => void;
	/** Stops every observer, timer and subscription. */
	dispose: () => void;
}

/** First paint renders at this width on every runtime, server included. */
export const FIRST_PAINT_WIDTH = 1024;

const ANSWERS_FIRST_LAYER = new Set(['accept-all', 'reject-all']);
const PRESSES_AT_ONCE = new Set(['objection-switch', 'consent-step']);

/** What the draft edit `id` made in `seen` no longer matches in `now`. */
const changedSince = function changedSince(
	seen: SurfaceEnvelope,
	now: SurfaceEnvelope,
	id: string
): boolean {
	const before = seen.controls.find((c) => c.id === id);
	const after = now.controls.find((c) => c.id === id);
	return (
		after === undefined ||
		before?.value !== after.value ||
		before?.disabled !== after.disabled ||
		before?.lockReason !== after.lockReason
	);
};

const STALE_NOTE =
	'A choice changed since you opened this. Review and save again.';

const loadFormatter = async (): Promise<SurfaceWordingFormatter> => {
	const { formatMessage } = await import('@inth/policy-packs/message');
	return (template, variables) => formatMessage(template, variables as never);
};

// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure over the session, its draft and listeners.
export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: {
		adapter?: SurfaceAdapter;
		/** Without `matchMedia`, the width a responsive act is recorded at until the viewport is read. */
		viewportWidth?: number;
		/** Loads the formatter `settingsOpened` hands the session; the ICU one by default. */
		loadFormatter?: () => Promise<SurfaceWordingFormatter>;
		/** The host's prompt presentation; see {@link SurfaceController.setPresentation}. */
		presentation?: SurfaceLayoutInput['presentation'];
	} = {}
): SurfaceController {
	const adapter = options.adapter ?? createDomAdapter();
	const listeners = new Set<() => void>();
	const running = new Set<() => void>();
	const delivered = new Set<string>();
	const reported = new Set<string>();
	const draft = new Map<string, boolean>();
	let draftView: SurfaceView | null = null;
	let width = options.viewportWidth ?? FIRST_PAINT_WIDTH;
	let { presentation } = options;
	let confirm: SurfaceConfirm | null = null;
	let staleNote = false;
	let formatterAsked = false;
	// The banner: unseen, open until answered, then done for this page load
	// and this policy (§4.3).
	type Shown = Omit<SurfaceBanner, 'actions'>;
	let banner: {
		phase: 'unseen' | 'open' | 'done';
		policy: string | undefined;
		shown: Shown | null;
	} = { phase: 'unseen', policy: undefined, shown: null };
	let local = 0;
	let cached: SurfaceState | null = null;
	let cachedFrom: {
		envelope: unknown;
		view: unknown;
		local: number;
		lifts: string;
	} | null = null;
	let unsubscribe: (() => void) | null = null;
	let disposed = false;

	interface Watch {
		readonly carrier: CarrierId;
		readonly element: Element;
		readonly code: boolean;
		armed: string | null;
		stop: (() => void) | null;
	}
	const watches = new Set<Watch>();

	const track = function track(cancel: () => void): () => void {
		const stop = () => {
			running.delete(stop);
			cancel();
		};
		running.add(stop);
		return stop;
	};

	const textNow = (): SurfaceText =>
		createSurfaceText(
			{
				language: session.view?.wording?.language ?? 'en',
				slotText: (slot) => session.slotText(slot),
			},
			getTextDirection
		);

	const viewOf = (env: SurfaceEnvelope, text: SurfaceText): SurfaceView => ({
		authority: session.subjectId ?? null,
		capture: session.capture(),
		container: env.container,
		envelope: env,
		language: text.language,
		policy: session.view?.policy.hash,
		revision: env.controls[0]?.viewRevision,
		wording: session.view?.wording?.templateSet,
	});

	/** The layout `env` renders with: the host's presentation, else its own container. */
	const layoutOf = (env: SurfaceEnvelope): SurfaceLayout =>
		resolveSurfaceLayout(env, {
			pageBlocking: session.view?.policy.duties?.pageBlocking,
			presentation,
		});

	/** The container on screen now, by the media query the stock banner picks its layout with. */
	const onScreen = function onScreen(view: SurfaceView): SurfaceContainer {
		const layout = layoutOf(view.envelope);
		const phone = adapter.narrow?.() ?? isPhoneWidth(width);
		return renderedContainerOf(phone ? layout.phone : layout.desktop);
	};

	const carriersOf = function carriersOf(
		env: SurfaceEnvelope,
		text: SurfaceText,
		keep: (id: CarrierId) => boolean
	): Partial<Record<CarrierId, SurfaceCarrier>> {
		const targets = carrierTargets(env, session.view?.policy.notices ?? []);
		const links = surfaceLinks(env);
		const unsent = (label: SurfaceLabel | null) =>
			!label || label.code === true;
		const copy: Partial<Record<CarrierId, string | undefined>> = {
			firstLayer: unsent(text.slot(NOTICE_SLOTS.firstLayerBody))
				? NOTICE_SLOTS.firstLayerBody
				: undefined,
			noticeAtCollection:
				links.noticeAtCollection &&
				unsent(text.labelOf(links.noticeAtCollection))
					? NOTICE_SLOTS.noticeAtCollection
					: undefined,
			settingsLink:
				links.settings && unsent(text.labelOf(links.settings))
					? NOTICE_SLOTS.settingsLink
					: undefined,
		};
		const out: Partial<Record<CarrierId, SurfaceCarrier>> = {};
		for (const [id, list] of Object.entries(targets) as [
			CarrierId,
			readonly string[],
		][]) {
			if (!keep(id)) {
				continue;
			}
			const objection = id.startsWith('objection:')
				? env.controls.find((c) => `objection:${c.id}` === id)
				: undefined;
			const missing =
				copy[id] ??
				(objection && unsent(text.labelOf(objection))
					? objection.id
					: undefined);
			out[id] = { missing: missing ? [missing] : [], targets: list };
		}
		return out;
	};

	const placedPersistent = (control: SurfaceControl): boolean =>
		(control.rights ?? []).some((id) =>
			session.view?.policy.rights
				?.find((r) => r.id === id)
				?.placement.includes('persistent-link')
		);

	const snapshotBanner = function snapshotBanner(env: SurfaceEnvelope): Shown {
		const text = textNow();
		const links = surfaceLinks(env);
		return {
			body: text.slot(NOTICE_SLOTS.firstLayerBody),
			carriers: carriersOf(
				env,
				text,
				(id) => id === 'firstLayer' || id.startsWith('objection:')
			),
			close: links.close,
			footer: surfaceActions(env, 'first'),
			objections: links.objections.filter((c) => c.layer === 'first'),
			rights: links.rights.filter(
				(c) => c.layer === 'first' && !placedPersistent(c)
			),
			title: text.slot(NOTICE_SLOTS.firstLayerTitle),
			view: viewOf(env, text),
		};
	};

	/** Opens the banner the first time a first layer is due, once per page and policy. */
	const reconcile = function reconcile(): void {
		const env = session.envelope;
		const policy = session.view?.policy.hash;
		if (banner.policy !== policy) {
			banner = { phase: 'unseen', policy, shown: null };
		}
		if (
			env === null ||
			env.firstLayer === 'none' ||
			banner.phase !== 'unseen'
		) {
			return;
		}
		banner = { phase: 'open', policy, shown: snapshotBanner(env) };
	};

	const rowView = function rowView(
		text: SurfaceText,
		row: SurfaceRow
	): SurfaceRowView {
		const { control } = row;
		const label = text.labelOf(control, fallbackTitle(control));
		return {
			checked: row.checked,
			children: row.children.map((child) => rowView(text, child)),
			disabled: row.disabled,
			id: control.id,
			kind: control.kind,
			lang: label?.lang ?? text.language,
			note: row.needsGuardian
				? (text.slot('note.needs-guardian')?.text ??
					ENGLISH_SURFACE_TEXT.needsGuardian)
				: undefined,
			title: label?.text ?? '',
		};
	};

	const rightEntriesOf = (text: SurfaceText, links: SurfaceLinks | null) =>
		(links?.rights ?? []).flatMap((control) =>
			(control.rights ?? []).map((right) => ({
				control,
				exercised: control.exercised?.includes(right) ?? false,
				label:
					(control.rights?.length ?? 0) > 1
						? (text.slot(`control.right:${right}`)?.text ?? text.label(control))
						: text.label(control),
				right,
			}))
		);

	const confirmNow = function confirmNow(): SurfaceConfirm | null {
		// Core lists a step 1 only inside its window on the session clock.
		return confirm &&
			session.pendingLifts.some((p) => p.requestId === confirm?.requestId)
			? confirm
			: null;
	};

	// oxlint-disable-next-line complexity -- One projection of the envelope.
	const compute = function compute(): SurfaceState {
		const env = session.envelope;
		const text = textNow();
		const view = env ? viewOf(env, text) : null;
		const shown = banner.phase === 'open' ? banner.shown : null;
		// The banner's own view: delivery that ends the first layer does not move it.
		const layoutEnv = shown?.view.envelope ?? env;
		const layout = layoutEnv ? layoutOf(layoutEnv) : null;
		const settings = env ? surfaceActions(env, 'settings') : null;
		const labels: Partial<Record<SurfaceAction, string>> = {};
		for (const actions of [settings, shown?.footer]) {
			for (const [action, id] of Object.entries(actions?.controls ?? {})) {
				const label =
					id === SAVE_CONTROL
						? (text.slot('control.save')?.text ?? ENGLISH_SURFACE_TEXT.save)
						: text.slot(`control.${id}`)?.text;
				if (label !== undefined) {
					labels[action as SurfaceAction] = label;
				}
			}
		}
		const links = env ? surfaceLinks(env) : null;
		const rows = env ? surfaceRows(env, draft) : [];
		const legal = session.view?.legalLinks ?? {};
		const carriers = env
			? carriersOf(
					env,
					text,
					(id) => id === 'noticeAtCollection' || id === 'settingsLink'
				)
			: {};
		const errors = [
			...Object.entries({ ...shown?.carriers, ...carriers }).flatMap(
				([id, c]) =>
					c && c.missing.length > 0
						? [`${id}: no pack wording for ${c.missing.join(', ')}`]
						: []
			),
			...(env?.controls ?? [])
				.filter((c) => c.locked && !text.labelOf(c))
				.map((c) => `${c.id}: no pack wording for this locked control`),
		];
		const shownBanner: SurfaceBanner | null = shown
			? {
					...shown,
					// oxlint-disable-next-line no-use-before-define -- `compute` runs only once a state is read, after every action exists.
					actions: makeActions('first', () => shown.view, 'banner'),
					objections: shown.objections.map(
						(c) =>
							env?.controls.find((now) => now.id === c.id) ?? {
								...c,
								disabled: true,
							}
					),
					// A right's status shows as soon as it is exercised.
					rights: shown.rights.map(
						(c) => env?.controls.find((now) => now.id === c.id) ?? c
					),
				}
			: null;
		return {
			// oxlint-disable-next-line no-use-before-define -- As above.
			actions: makeActions('settings', () => view, 'dialog'),
			banner: shownBanner,
			blocking: layout?.desktop.blocking ?? false,
			cancelText: text.slot('control.cancel')?.text ?? 'Cancel',
			carriers,
			closeText: text.slot('control.close')?.text ?? 'Close',
			confirm: confirmNow(),
			confirmText:
				text.slot('confirm.lift')?.text ??
				'Confirm that you want to allow this again.',
			confirmYesText: text.slot('confirm.lift.yes')?.text ?? 'Confirm',
			container: layoutEnv?.container ?? null,
			description: shown?.body?.text,
			envelope: env,
			errors,
			exercisedText:
				text.slot('status.exercised')?.text ?? ENGLISH_SURFACE_TEXT.exercised,
			first: shown?.footer ?? null,
			labels,
			layout,
			liftText: text.slot('control.lift')?.text ?? 'Allow again',
			links,
			noticeHref:
				(links?.noticeAtCollection && legal[links.noticeAtCollection.id]) ??
				legal.privacyPolicy ??
				'#',
			persistent: {
				// oxlint-disable-next-line no-use-before-define -- As above.
				actions: makeActions('first', () => view, 'widget'),
				label:
					text.slot('links.label')?.text ?? ENGLISH_SURFACE_TEXT.privacyLinks,
				noticeAtCollection: links?.noticeAtCollection,
				rights: (links?.rights ?? []).filter(placedPersistent),
				settings: links?.settings,
				signalStatus: links?.signalStatus,
			},
			rightEntries: rightEntriesOf(text, links),
			rowViews: [
				...rows.map((row) => rowView(text, row)),
				...(links?.objections ?? []).map((c) => {
					const label = text.labelOf(c, fallbackTitle(c));
					return {
						checked: c.value === true,
						children: [],
						disabled: c.disabled === true,
						id: c.id,
						kind: c.kind,
						lang: label?.lang ?? text.language,
						note: undefined,
						title: label?.text ?? '',
					};
				}),
			],
			rows,
			settings,
			staleNote: staleNote
				? (text.slot('note.stale-view')?.text ?? STALE_NOTE)
				: undefined,
			text,
			title: shown?.title?.text,
			view,
		};
	};

	const liftsKey = () => session.pendingLifts.map((p) => p.requestId).join(' ');

	// The same envelope, view and local state give the same state object,
	// subscribed or not, so a framework can compare snapshots by identity.
	const getState = (): SurfaceState => {
		const { envelope, view } = session;
		const lifts = confirm ? liftsKey() : '';
		if (
			cached === null ||
			cachedFrom?.envelope !== envelope ||
			cachedFrom.view !== view ||
			cachedFrom.local !== local ||
			cachedFrom.lifts !== lifts
		) {
			reconcile();
			cached = compute();
			cachedFrom = { envelope, lifts, local, view };
			for (const error of cached.errors) {
				if (!reported.has(error)) {
					reported.add(error);
					console.error(
						`@inth/sdk: ${error}; nothing it carries is delivered.`
					);
				}
			}
		}
		return cached;
	};

	const carriedBy = (state: SurfaceState, carrier: CarrierId) =>
		carrier === 'firstLayer' || carrier.startsWith('objection:')
			? state.banner?.carriers[carrier]
			: state.carriers[carrier];

	/** (Re)watches `watch` when what its carrier still has to deliver changed. */
	const arm = function arm(watch: Watch): void {
		const seen = carriedBy(getState(), watch.carrier);
		const owed =
			seen && !watch.code && seen.missing.length === 0
				? seen.targets.filter((t) => !delivered.has(t))
				: [];
		const key = owed.length > 0 ? owed.join('\n') : null;
		if (key === watch.armed && (key === null || watch.stop)) {
			return;
		}
		watch.stop?.();
		watch.stop = null;
		watch.armed = key;
		if (key === null) {
			return;
		}
		watch.stop = adapter.observeVisible(watch.element, () => {
			watch.stop = null;
			watch.armed = null;
			// At the frame: deliver only what the carrier still renders.
			const still = carriedBy(getState(), watch.carrier);
			if (!still || still.missing.length > 0) {
				return;
			}
			for (const target of owed) {
				if (still.targets.includes(target) && !delivered.has(target)) {
					delivered.add(target);
					session.markDelivered(target);
				}
			}
		});
	};

	const notify = function notify(): void {
		local += 1;
		for (const watch of watches) {
			arm(watch);
		}
		for (const listener of listeners) {
			listener();
		}
	};

	const answered = function answered(): void {
		if (banner.phase !== 'done') {
			banner = {
				phase: 'done',
				policy: session.view?.policy.hash,
				shown: null,
			};
			notify();
		}
	};

	/**
	 * Core refused a choice made in a view that changed (§3.4 rule 3): show
	 * the current one, keep only edits to controls that did not change, and
	 * say so. Nothing retries with the old view.
	 */
	const rebase = function rebase(): void {
		const env = session.envelope;
		if (banner.phase === 'open') {
			if (env === null || env.firstLayer === 'none') {
				banner = { ...banner, phase: 'done', shown: null };
			} else {
				banner = { ...banner, shown: snapshotBanner(env) };
			}
		}
		if (draftView && env) {
			for (const id of [...draft.keys()]) {
				if (changedSince(draftView.envelope, env, id)) {
					draft.delete(id);
				}
			}
			draftView = draft.size > 0 ? viewOf(env, textNow()) : null;
		}
		staleNote = true;
		notify();
	};

	/** What every act carries: the view it was made in and the container on screen (§3.4 rule 3, §4.3). */
	const stamp = function stamp(
		view: SurfaceView | null | undefined
	): SurfacePressOptions {
		const shownIn = view ?? getState().view;
		if (!shownIn) {
			return {};
		}
		const out: SurfacePressOptions = { container: onScreen(shownIn) };
		if (shownIn.capture) {
			out.view = shownIn.capture;
		}
		return out;
	};

	const settled = async function settled<T extends SurfacePressResult>(
		result: Promise<T>
	): Promise<T> {
		const out = await result;
		if (!disposed && !out.ok && out.reason === 'stale-view') {
			rebase();
		} else if (!disposed && out.ok && staleNote) {
			staleNote = false;
			notify();
		}
		return out;
	};

	const openConfirm = function openConfirm(
		control: string,
		right: string | undefined,
		step: { requestId: string; expiresAt: string }
	): void {
		confirm = {
			control,
			deadline: Date.parse(step.expiresAt),
			requestId: step.requestId,
			right,
		};
		notify();
	};

	const press = async function press(
		control: string,
		pressOptions: SurfacePressOptions,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const shownIn = (view ?? getState().view)?.envelope;
		const entry = shownIn?.controls.find((c) => c.id === control);
		const result = await settled(
			session.press(control, { ...stamp(view), ...pressOptions })
		);
		if (disposed) {
			return result;
		}
		if (result.ok && result.confirmationRequired) {
			openConfirm(control, pressOptions.right, result.confirmationRequired);
		}
		if (result.ok && entry && ANSWERS_FIRST_LAYER.has(entry.kind)) {
			answered();
		}
		return result;
	};

	const discardDraft = function discardDraft(): void {
		if (draft.size > 0 || draftView || staleNote) {
			draft.clear();
			draftView = null;
			staleNote = false;
			notify();
		}
	};

	const settle = async function settle(
		result: Promise<SurfacePressResult>,
		host: SurfaceHost
	): Promise<void> {
		if ((await result).ok && !disposed) {
			discardDraft();
			host.closeSettings();
			answered();
		}
	};

	const save = function save(
		source: SurfaceSource,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		// The draft keeps the view of its first edit; a retry sends the same,
		// until core refuses it as stale and the draft is rebased.
		return settled(
			session.save({
				...stamp(draftView ?? view),
				draft: new Map(draft),
				source,
			})
		);
	};

	// Acknowledge and close only end the prompt (§4.6): once delivery has
	// answered the first layer they have nothing to record, and still close it.
	const after = async function after(
		result: Promise<SurfacePressResult>
	): Promise<void> {
		const out = await settled(result);
		if (!disposed && (out.ok || session.envelope?.firstLayer === 'none')) {
			answered();
		}
	};

	const bannerView = (view: SurfaceView | null | undefined) =>
		view ?? getState().banner?.view ?? getState().view;

	const sourceOf = (layer: 'first' | 'settings'): SurfaceSource =>
		layer === 'first' ? 'banner' : 'dialog';

	const act = function act(
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view: SurfaceView | null | undefined,
		source: SurfaceSource,
		actionAt?: number
	): void {
		const state = getState();
		const actions = layer === 'first' ? state.first : state.settings;
		const id = actions?.controls[action];
		const at = actionAt === undefined ? {} : { actionAt };
		if (action === 'customize') {
			host.openSettings();
			if (id !== undefined) {
				void press(id, { source, ...at }, view);
			}
		} else if (action === 'save') {
			void settle(save(source, view), host);
		} else if (action === 'dismiss') {
			const shownIn = bannerView(view);
			const shown = shownIn?.envelope.controls.find(
				(c) => c.kind === 'acknowledge'
			);
			const acknowledged: Parameters<ControllerSession['acknowledge']>[0] = {
				source,
				...stamp(shownIn),
				...at,
			};
			if (shown?.notice) {
				acknowledged.notice = shown.notice.id;
			}
			void after(session.acknowledge(acknowledged));
		} else if (id !== undefined && layer === 'settings') {
			void settle(press(id, { source, ...at }, view), host);
		} else if (id !== undefined) {
			void press(id, { source, ...at }, view);
		}
	};

	const pressRight = function pressRight(
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const entry = (view ?? getState().view)?.envelope.controls.find(
			(c) => c.id === control
		);
		if (right === undefined && (entry?.rights?.length ?? 0) > 1) {
			host.openSettings();
			return;
		}
		void press(control, right ? { right, source } : { source }, view);
	};

	const lift = function lift(
		control: string,
		right: string | undefined,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const step = session.pendingLifts.find(
			(p) => p.control === control && (right === undefined || p.right === right)
		);
		if (step) {
			// Step 1 is still open in core: only its confirmation completes the lift.
			openConfirm(control, right, step);
			return;
		}
		void press(
			control,
			right ? { lift: true, right, source } : { lift: true, source },
			view
		);
	};

	const toggle = function toggle(
		control: string,
		value: boolean,
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		const shownIn = view ?? getState().view;
		const kind = shownIn?.envelope.controls.find((c) => c.id === control)?.kind;
		if (kind !== undefined && PRESSES_AT_ONCE.has(kind)) {
			void press(control, { source, value }, shownIn);
			return;
		}
		draftView ??= shownIn;
		draft.set(control, value);
		notify();
	};

	const end = function end(
		how: 'close' | 'continue',
		view: SurfaceView | null | undefined,
		source: SurfaceSource
	): void {
		void after(session.dismiss(how, { source, ...stamp(bannerView(view)) }));
	};

	const live =
		<T extends unknown[]>(run: (...args: T) => void) =>
		(...args: T): void => {
			if (!disposed) {
				run(...args);
			}
		};

	// Bound in `compute()`, called only once a state is read.
	const makeActions = function makeActions(
		layer: 'first' | 'settings',
		shownView: () => SurfaceView | null,
		source: SurfaceSource
	): SurfaceBoundActions {
		const current = () => getState().view;
		// A banner objection switch shows the current value and presses from it (B1).
		const viewFor = (control: string) => {
			const kind = current()?.envelope.controls.find(
				(c) => c.id === control
			)?.kind;
			return layer === 'first' && kind === 'objection-switch'
				? current()
				: shownView();
		};
		const actions: SurfaceBoundActions = {
			act: live((action, host) =>
				act(action, layer, host, shownView(), source)
			),
			as: (next) => makeActions(layer, shownView, next),
			close: live(() => end('close', shownView(), source)),
			continue: live(() => end('continue', shownView(), source)),
			lift: live((control, right) => lift(control, right, shownView(), source)),
			press: (control, pressOptions = {}) =>
				disposed
					? Promise.resolve({ ok: false, reason: 'disposed' })
					: press(control, { ...pressOptions, source }, viewFor(control)),
			pressRight: live((control, host, right) =>
				pressRight(control, layer, host, right, shownView(), source)
			),
			source,
			toggle: live((control, value) =>
				toggle(control, value, shownView(), source)
			),
		};
		return actions;
	};

	const setViewportWidth = function setViewportWidth(next: number): void {
		width = next;
	};

	const setPresentation = function setPresentation(
		next: SurfaceLayoutInput['presentation']
	): void {
		presentation = next;
		notify();
	};

	return {
		act: live((action, layer, host, view, source) =>
			act(action, layer, host, view, source ?? sourceOf(layer))
		),
		bind: (control, element) => bindControl(session, control, element),
		cancelLift: live(() => {
			if (confirm) {
				session.cancel(confirm.requestId);
			}
			confirm = null;
			notify();
		}),
		close: live((view, source) => end('close', view, source ?? 'banner')),
		closeSettings: live((host) => {
			discardDraft();
			host.closeSettings();
		}),
		async confirmLift(source = 'dialog') {
			const open = confirmNow();
			if (disposed || !open) {
				return { ok: false, reason: 'not-in-envelope' };
			}
			const result = await session.confirm(open.requestId, { source });
			if (
				!disposed &&
				confirm === open &&
				(result.ok || result.reason === 'step-expired')
			) {
				confirm = null;
				notify();
			}
			return result;
		},
		continue: live((view, source) => end('continue', view, source ?? 'banner')),
		dispose() {
			disposed = true;
			for (const watch of watches) {
				watch.stop?.();
			}
			watches.clear();
			for (const stop of [...running]) {
				stop();
			}
			unsubscribe?.();
			unsubscribe = null;
			listeners.clear();
		},
		getState,
		lift: live((control, right, view, source) =>
			lift(control, right, view, source ?? 'dialog')
		),
		observe(carrier, element, observeOptions = {}) {
			if (disposed) {
				return () => undefined;
			}
			const watch: Watch = {
				armed: null,
				carrier,
				code: observeOptions.code === true,
				element,
				stop: null,
			};
			watches.add(watch);
			arm(watch);
			return () => {
				watch.stop?.();
				watches.delete(watch);
			};
		},
		press: (control, pressOptions = {}, view = undefined) =>
			disposed
				? Promise.resolve({ ok: false, reason: 'disposed' })
				: press(control, pressOptions, view),
		pressRight: live((control, layer, host, right, view, source) =>
			pressRight(control, layer, host, right, view, source ?? sourceOf(layer))
		),
		replayTap(tap, host) {
			const shown = getState().banner;
			const action = (
				{
					accept: 'accept',
					customize: 'customize',
					dismiss: 'dismiss',
					reject: 'reject',
				} as const
			)[tap.action as 'accept'];
			// A tap counts only on the banner whose envelope it was made on.
			if (
				disposed ||
				!shown ||
				action === undefined ||
				tap.prompt !== shown.view.envelope.hash
			) {
				return false;
			}
			act(action, 'first', host, shown.view, 'banner', tap.at);
			return true;
		},
		setPresentation: live(setPresentation),
		setViewportWidth: live(setViewportWidth),
		settingsOpened: live(() => {
			if (formatterAsked || !session.setWordingFormatter) {
				return;
			}
			formatterAsked = true;
			const load = async () => {
				try {
					const format = await (options.loadFormatter ?? loadFormatter)();
					if (!disposed) {
						session.setWordingFormatter?.(format);
					}
				} catch (failure) {
					formatterAsked = false;
					console.error(
						'@inth/sdk: the wording formatter failed to load; wording keeps plain substitution.',
						failure
					);
				}
			};
			void load();
		}),
		subscribe(listener) {
			if (disposed) {
				return () => undefined;
			}
			listeners.add(listener);
			if (unsubscribe === null) {
				unsubscribe = session.subscribe(notify);
				const measured = adapter.viewportWidth();
				if (measured !== undefined) {
					width = measured;
				}
				const stopViewport = track(adapter.watchViewport(setViewportWidth));
				const stopSession = unsubscribe;
				unsubscribe = () => {
					stopSession();
					stopViewport();
				};
			}
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					unsubscribe?.();
					unsubscribe = null;
				}
			};
		},
		toggle: live((control, value, view, source) =>
			toggle(control, value, view, source ?? 'dialog')
		),
	};
};

/** What a server render has instead of a session: the `/init` view and its envelope. */
export interface FirstPaintInput {
	readonly envelope: SurfaceEnvelope | null;
	readonly view: ControllerSession['view'];
	readonly subjectId?: string;
	/** Formatted slot text; defaults to the `/init` wording with no substitution. */
	readonly slotText?: (slot: string) => SurfaceLabel | null;
	/** The host's prompt presentation, as the browser's controller gets it. */
	readonly presentation?: SurfaceLayoutInput['presentation'];
}

const refused = (): Promise<SurfacePressResult> =>
	Promise.resolve({ ok: false, reason: 'first-paint' });

/**
 * The state a server render paints from an envelope, with no session
 * (Astro, §4.2): the same projection the browser's controller starts with,
 * so hydration matches. Its actions record nothing.
 */
export const projectFirstPaint = function projectFirstPaint(
	input: FirstPaintInput
): SurfaceState {
	const slots = new Map(
		(input.view?.wording?.slots ?? []).map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const inert: ControllerSession = {
		acknowledge: refused,
		cancel: () => undefined,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope: input.envelope,
		markDelivered: () => undefined,
		pendingLifts: [],
		press: refused,
		save: refused,
		slotText: input.slotText ?? ((slot) => slots.get(slot) ?? null),
		subjectId: input.subjectId,
		subscribe: () => () => undefined,
		view: input.view,
	};
	const controller = createSurfaceController(inert, {
		adapter: {
			observeVisible: () => () => undefined,
			schedule: () => () => undefined,
			viewportWidth: () => undefined,
			watchViewport: () => () => undefined,
		},
		presentation: input.presentation,
	});
	const state = controller.getState();
	controller.dispose();
	return state;
};
