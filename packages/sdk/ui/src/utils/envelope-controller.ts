/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2–§4.6): the banner's once-per-page lifecycle, the
 * settings draft and the view it was made in, press routing, rights and
 * their two-step lift, persistent links, labelled rows, deliveries and
 * render-check binding. `getState()` is a pure projection of the session
 * and the controller's own state; timers, visibility and the viewport go
 * through a {@link SurfaceAdapter}. Frameworks wrap it in their own
 * reactivity and render its state.
 */

import { bindControl, createDomAdapter } from './envelope-binding';
import type { BindingSession, SurfaceAdapter } from './envelope-binding';
import {
	carrierTargets,
	containerLayout,
	createSurfaceText,
	ENGLISH_SURFACE_TEXT,
	NOTICE_SLOTS,
	resolveSurfaceContainer,
	SAVE_CONTROL,
	surfaceActions,
	surfaceLinks,
	surfaceRows,
} from './envelope-surface';
import type {
	CarrierId,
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

/**
 * What the person saw when they acted (§3.4 rule 3). Every state carries
 * one; a wrapper passes the `view` of the state it rendered back with each
 * action, so an action is judged against what was on screen, not against
 * whatever the session holds when the handler runs.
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
	/** The container rendered (§4.3). */
	readonly container: SurfaceContainer;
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
	/** Two-step lifts waiting for `confirm`, inside their window (§10.7). */
	readonly pendingLifts: readonly {
		readonly requestId: string;
		readonly control: string | null;
		readonly right: string;
		readonly expiresAt: string;
	}[];
	/** A wording slot formatted with the variables acts record (§5.1). */
	slotText: (slot: string) => SurfaceLabel | null;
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
	}): Promise<{ ok: boolean }>;
	dismiss: (
		how: 'close' | 'continue',
		options?: { source?: SurfaceSource }
	) => Promise<{ ok: boolean }>;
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
	/** Slots or locked controls with no pack text; nothing is delivered while any is missing. */
	readonly missing: readonly string[];
}

/** The banner as it was when it opened; delivery does not change it (§4.3). */
export interface SurfaceBanner {
	readonly view: SurfaceView;
	readonly actions: SurfaceActions;
	readonly title: SurfaceLabel | null;
	readonly body: SurfaceLabel | null;
	/** First-layer controls the banner shows besides its footer. */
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
	/** Epoch ms of core's deadline; the panel closes then. */
	readonly deadline: number;
}

export interface SurfaceState {
	readonly envelope: SurfaceEnvelope | null;
	/** Pass back with every action made from what this state rendered. */
	readonly view: SurfaceView | null;
	readonly text: SurfaceText;
	/** The banner while it is open: from the first time a first layer is due until answered. */
	readonly banner: SurfaceBanner | null;
	/** The banner's footer, `banner?.actions`. */
	readonly first: SurfaceActions | null;
	/** The banner's `firstLayer.title` and `firstLayer.body` text. */
	readonly title: string | undefined;
	readonly description: string | undefined;
	readonly settings: SurfaceActions | null;
	readonly container: SurfaceContainer | null;
	readonly layout: ReturnType<typeof containerLayout> | null;
	/** `pageBlocking` chosen by presentation. */
	readonly blocking: boolean;
	readonly rows: readonly SurfaceRow[];
	readonly rowViews: readonly SurfaceRowView[];
	readonly links: SurfaceLinks | null;
	/**
	 * The links required on every page, whatever surface the host mounts
	 * (§4.2): rights placed as persistent links, the notice at collection,
	 * the signal line and the settings link carrying an objectable notice.
	 */
	readonly persistent: {
		readonly rights: readonly SurfaceControl[];
		readonly noticeAtCollection: SurfaceControl | undefined;
		readonly signalStatus: SurfaceControl | undefined;
		readonly settings: SurfaceControl | undefined;
	};
	/** Each right of an alternative group separately, as settings list them. */
	readonly rightEntries: readonly SurfaceRightEntry[];
	/** Action labels from the wording, when the server sent them. */
	readonly labels: Partial<Record<SurfaceAction, string>>;
	readonly confirm: SurfaceConfirm | null;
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
	/** A footer action on the banner (`first`) or in settings. */
	act: (
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		view?: SurfaceView | null
	) => void;
	press: (
		control: string,
		options?: { source?: SurfaceSource; value?: boolean },
		view?: SurfaceView | null
	) => Promise<SurfacePressResult>;
	/**
	 * A right link's title: exercises the right. An alternative group on the
	 * banner opens settings, which list each right.
	 */
	pressRight: (
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right?: string,
		view?: SurfaceView | null
	) => void;
	/** "Allow again": a two-step right asks for confirmation first. */
	lift: (control: string, right?: string, view?: SurfaceView | null) => void;
	/** Confirms the open lift: step 2 under step 1's request. */
	confirmLift: () => Promise<SurfacePressResult>;
	cancelLift: () => void;
	/** Close: `dismiss('close')`. */
	close: (view?: SurfaceView | null) => void;
	/** An explicit Continue: `dismiss('continue')`. */
	continue: (view?: SurfaceView | null) => void;
	/** A switch row: objection and step switches press at once, others stage in the draft. */
	toggle: (control: string, value: boolean, view?: SurfaceView | null) => void;
	/** Escape or Cancel on settings: closes them and drops the draft; nothing is recorded. */
	closeSettings: (host: SurfaceHost) => void;
	bind: (control: string, element: Element) => () => void;
	/** Delivers `carrier`'s targets once `element` is visible for a frame. */
	observe: (carrier: CarrierId, element: Element) => () => void;
	setViewportWidth: (width: number) => void;
	/** Stops every observer, timer and subscription. */
	dispose: () => void;
}

/** First paint renders at this width on every runtime, server included. */
export const FIRST_PAINT_WIDTH = 1024;

const ANSWERS_FIRST_LAYER = new Set(['accept-all', 'reject-all']);

// oxlint-disable-next-line max-lines-per-function -- One closure over the session, its draft and listeners.
export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: {
		adapter?: SurfaceAdapter;
		/** Defaults to {@link FIRST_PAINT_WIDTH}, so server and client first paints match. */
		viewportWidth?: number;
		now?: () => number;
	} = {}
): SurfaceController {
	const now = options.now ?? Date.now;
	const adapter = options.adapter ?? createDomAdapter();
	const listeners = new Set<() => void>();
	const running = new Set<() => void>();
	const delivered = new Set<string>();
	const reported = new Set<string>();
	const draft = new Map<string, boolean>();
	let draftView: SurfaceView | null = null;
	let width = options.viewportWidth ?? FIRST_PAINT_WIDTH;
	let confirm: SurfaceConfirm | null = null;
	// The banner: unseen, open until answered, then done for this page load
	// and this policy (§4.3).
	let banner: {
		phase: 'unseen' | 'open' | 'done';
		policy: string | undefined;
		shown: SurfaceBanner | null;
	} = { phase: 'unseen', policy: undefined, shown: null };
	let local = 0;
	let cached: SurfaceState | null = null;
	let cachedFrom: { envelope: unknown; view: unknown; local: number } | null =
		null;
	let unsubscribe: (() => void) | null = null;
	let disposed = false;

	const track = function track(cancel: () => void): () => void {
		const stop = () => {
			running.delete(stop);
			cancel();
		};
		running.add(stop);
		return stop;
	};

	const notify = function notify(): void {
		local += 1;
		for (const listener of listeners) {
			listener();
		}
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
		container: resolveSurfaceContainer(env, width),
		envelope: env,
		language: text.language,
		policy: session.view?.policy.hash,
		revision: env.controls[0]?.viewRevision,
		wording: session.view?.wording?.templateSet,
	});

	const carriersOf = function carriersOf(
		env: SurfaceEnvelope,
		text: SurfaceText,
		keep: (id: CarrierId) => boolean
	): Partial<Record<CarrierId, SurfaceCarrier>> {
		const targets = carrierTargets(env, session.view?.policy.notices ?? []);
		const links = surfaceLinks(env);
		const copy: Partial<Record<CarrierId, string | undefined>> = {
			firstLayer: text.slot(NOTICE_SLOTS.firstLayerBody)
				? undefined
				: NOTICE_SLOTS.firstLayerBody,
			noticeAtCollection:
				links.noticeAtCollection && !text.labelOf(links.noticeAtCollection)
					? NOTICE_SLOTS.noticeAtCollection
					: undefined,
			settingsLink:
				links.settings && !text.labelOf(links.settings)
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
				(objection && !text.labelOf(objection) ? objection.id : undefined);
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
		const text = textNow();
		const links = surfaceLinks(env);
		banner = {
			phase: 'open',
			policy,
			shown: {
				actions: surfaceActions(env, 'first'),
				body: text.slot(NOTICE_SLOTS.firstLayerBody),
				carriers: carriersOf(
					env,
					text,
					(id) => id === 'firstLayer' || id.startsWith('objection:')
				),
				close: links.close,
				objections: links.objections.filter((c) => c.layer === 'first'),
				rights: links.rights.filter(
					(c) => c.layer === 'first' && !placedPersistent(c)
				),
				title: text.slot(NOTICE_SLOTS.firstLayerTitle),
				view: viewOf(env, text),
			},
		};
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

	const rowView = function rowView(
		text: SurfaceText,
		row: SurfaceRow
	): SurfaceRowView {
		const { control } = row;
		const label = text.labelOf(control, control.operation ?? control.id);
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

	// oxlint-disable-next-line complexity -- One projection of the envelope.
	const compute = function compute(): SurfaceState {
		const env = session.envelope;
		const text = textNow();
		const shown = banner.phase === 'open' ? banner.shown : null;
		const settings = env ? surfaceActions(env, 'settings') : null;
		const labels: Partial<Record<SurfaceAction, string>> = {};
		for (const actions of [settings, shown?.actions]) {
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
		const container = env ? resolveSurfaceContainer(env, width) : null;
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
		return {
			banner: shown,
			blocking: env?.blocking === true,
			cancelText: text.slot('control.cancel')?.text ?? 'Cancel',
			carriers,
			closeText: text.slot('control.close')?.text ?? 'Close',
			confirm: confirm && now() <= confirm.deadline ? confirm : null,
			confirmText:
				text.slot('confirm.lift')?.text ??
				'Confirm that you want to allow this again.',
			confirmYesText: text.slot('confirm.lift.yes')?.text ?? 'Confirm',
			container,
			description: shown?.body?.text,
			envelope: env,
			errors,
			exercisedText:
				text.slot('status.exercised')?.text ?? ENGLISH_SURFACE_TEXT.exercised,
			first: shown?.actions ?? null,
			labels,
			layout: container ? containerLayout(container) : null,
			liftText: text.slot('control.lift')?.text ?? 'Allow again',
			links,
			noticeHref:
				(links?.noticeAtCollection && legal[links.noticeAtCollection.id]) ??
				legal.privacyPolicy ??
				'#',
			persistent: {
				noticeAtCollection: links?.noticeAtCollection,
				rights: (links?.rights ?? []).filter(placedPersistent),
				settings: links?.settings,
				signalStatus: links?.signalStatus,
			},
			rightEntries: rightEntriesOf(text, links),
			rowViews: [
				...rows.map((row) => rowView(text, row)),
				...(links?.objections ?? []).map((c) => {
					const label = text.labelOf(c, c.operation ?? c.id);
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
			text,
			title: shown?.title?.text,
			view: env ? viewOf(env, text) : null,
		};
	};

	// The same envelope, view and local state give the same state object,
	// subscribed or not, so a framework can compare snapshots by identity.
	const getState = (): SurfaceState => {
		const { envelope, view } = session;
		if (
			cached === null ||
			cachedFrom?.envelope !== envelope ||
			cachedFrom.view !== view ||
			cachedFrom.local !== local
		) {
			reconcile();
			cached = compute();
			cachedFrom = { envelope, local, view };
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

	/**
	 * What every act carries: the view it was made in (§3.4 rule 3). Core
	 * refuses an expansion a later restriction, policy, wording, language or
	 * authority overtook, and always records a restrictive act (rule 2).
	 */
	const stamp = function stamp(
		view: SurfaceView | null | undefined
	): SurfacePressOptions {
		const capture = (view ?? getState().view)?.capture;
		return capture ? { view: capture } : {};
	};

	const openConfirm = function openConfirm(
		control: string,
		right: string | undefined,
		step: { requestId: string; expiresAt: string }
	): void {
		const opened: SurfaceConfirm = {
			control,
			deadline: Date.parse(step.expiresAt),
			requestId: step.requestId,
			right,
		};
		confirm = opened;
		track(
			adapter.schedule(
				() => {
					if (confirm === opened) {
						confirm = null;
						notify();
					}
				},
				Math.max(0, opened.deadline - now())
			)
		);
		notify();
	};

	const press = async function press(
		control: string,
		pressOptions: SurfacePressOptions,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		const shownIn = (view ?? getState().view)?.envelope;
		const entry = shownIn?.controls.find((c) => c.id === control);
		const result = await session.press(control, {
			...stamp(view),
			...pressOptions,
		});
		if (result.ok && result.confirmationRequired) {
			openConfirm(control, pressOptions.right, result.confirmationRequired);
		}
		if (result.ok && entry && ANSWERS_FIRST_LAYER.has(entry.kind)) {
			answered();
		}
		return result;
	};

	const discardDraft = function discardDraft(): void {
		if (draft.size > 0 || draftView) {
			draft.clear();
			draftView = null;
			notify();
		}
	};

	const settle = async function settle(
		result: Promise<SurfacePressResult>,
		host: SurfaceHost
	): Promise<void> {
		if ((await result).ok) {
			discardDraft();
			host.closeSettings();
			answered();
		}
	};

	const save = function save(
		source: SurfaceSource,
		view: SurfaceView | null | undefined
	): Promise<SurfacePressResult> {
		// The draft keeps the view of its first edit; a retry sends the same.
		return session.save({
			...stamp(draftView ?? view),
			draft: new Map(draft),
			source,
		});
	};

	// Acknowledge and close only end the prompt (§4.6): once delivery has
	// answered the first layer they have nothing to record, and still close it.
	const after = async function after(
		result: Promise<{ ok: boolean }>
	): Promise<void> {
		if ((await result).ok || session.envelope?.firstLayer === 'none') {
			answered();
		}
	};

	const sourceOf = (layer: 'first' | 'settings'): SurfaceSource =>
		layer === 'first' ? 'banner' : 'dialog';

	const setViewportWidth = function setViewportWidth(next: number): void {
		const env = session.envelope;
		const changed =
			env !== null &&
			resolveSurfaceContainer(env, next) !==
				resolveSurfaceContainer(env, width);
		width = next;
		if (changed) {
			notify();
		}
	};
	let stopViewport: (() => void) | null = null;

	const live =
		<T extends unknown[]>(run: (...args: T) => void) =>
		(...args: T): void => {
			if (!disposed) {
				run(...args);
			}
		};

	return {
		act: live((action, layer, host, view) => {
			const state = getState();
			const actions = layer === 'first' ? state.first : state.settings;
			const id = actions?.controls[action];
			const source = sourceOf(layer);
			if (action === 'customize') {
				host.openSettings();
				if (id !== undefined) {
					void press(id, { source }, view);
				}
			} else if (action === 'save') {
				void settle(save(source, view), host);
			} else if (action === 'dismiss') {
				const shownIn = view ?? state.banner?.view;
				const shown = shownIn?.envelope.controls.find(
					(c) => c.kind === 'acknowledge'
				);
				void after(
					session.acknowledge(
						shown?.notice
							? { notice: shown.notice.id, source, ...stamp(shownIn) }
							: { source }
					)
				);
			} else if (id !== undefined && layer === 'settings') {
				void settle(press(id, { source }, view), host);
			} else if (id !== undefined) {
				void press(id, { source }, view);
			}
		}),
		bind: (control, element) => bindControl(session, control, element),
		cancelLift: live(() => {
			if (confirm) {
				session.cancel(confirm.requestId);
			}
			confirm = null;
			notify();
		}),
		close: live(() => {
			void after(session.dismiss('close', { source: 'banner' }));
		}),
		closeSettings: live((host) => {
			discardDraft();
			host.closeSettings();
		}),
		async confirmLift() {
			const open = confirm;
			if (disposed || !open) {
				return { ok: false, reason: 'not-in-envelope' };
			}
			const result = await session.confirm(open.requestId, {
				source: 'dialog',
			});
			if (confirm === open && (result.ok || result.reason === 'step-expired')) {
				confirm = null;
				notify();
			}
			return result;
		},
		continue: live(() => {
			void after(session.dismiss('continue', { source: 'banner' }));
		}),
		dispose() {
			disposed = true;
			for (const stop of [...running]) {
				stop();
			}
			unsubscribe?.();
			unsubscribe = null;
			listeners.clear();
		},
		getState,
		lift: live((control, right, view) => {
			const step = session.pendingLifts.find(
				(p) =>
					p.control === control && (right === undefined || p.right === right)
			);
			if (step && now() <= Date.parse(step.expiresAt)) {
				// Step 1 is still open: only its confirmation completes the lift.
				openConfirm(control, right, step);
				return;
			}
			void press(
				control,
				right
					? { lift: true, right, source: 'dialog' }
					: { lift: true, source: 'dialog' },
				view
			);
		}),
		observe(carrier, element) {
			if (disposed) {
				return () => undefined;
			}
			const carried = (state: SurfaceState) =>
				carrier === 'firstLayer' || carrier.startsWith('objection:')
					? state.banner?.carriers[carrier]
					: state.carriers[carrier];
			const seen = carried(getState());
			if (!seen || seen.missing.length > 0 || seen.targets.length === 0) {
				return () => undefined;
			}
			return track(
				adapter.observeVisible(element, () => {
					// At the frame: deliver only what the carrier still renders.
					const still = carried(getState());
					if (!still || still.missing.length > 0) {
						return;
					}
					for (const target of seen.targets) {
						if (still.targets.includes(target) && !delivered.has(target)) {
							delivered.add(target);
							session.markDelivered(target);
						}
					}
				})
			);
		},
		press: (control, pressOptions = {}, view = undefined) =>
			disposed
				? Promise.resolve({ ok: false, reason: 'disposed' })
				: press(control, pressOptions, view),
		pressRight: live((control, layer, host, right, view) => {
			const entry = (view ?? getState().view)?.envelope.controls.find(
				(c) => c.id === control
			);
			if (right === undefined && (entry?.rights?.length ?? 0) > 1) {
				host.openSettings();
				return;
			}
			const source = sourceOf(layer);
			void press(control, right ? { right, source } : { source }, view);
		}),
		setViewportWidth: live(setViewportWidth),
		subscribe(listener) {
			if (disposed) {
				return () => undefined;
			}
			listeners.add(listener);
			if (unsubscribe === null) {
				unsubscribe = session.subscribe(notify);
				// After first paint: from here on the viewport decides responsive containers.
				stopViewport = track(adapter.watchViewport(setViewportWidth));
				const measured = adapter.viewportWidth();
				if (measured !== undefined) {
					setViewportWidth(measured);
				}
			}
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					unsubscribe?.();
					unsubscribe = null;
					stopViewport?.();
					stopViewport = null;
				}
			};
		},
		toggle: live((control, value, view) => {
			const shownIn = (view ?? getState().view)?.envelope;
			const kind = shownIn?.controls.find((c) => c.id === control)?.kind;
			if (kind === 'objection-switch' || kind === 'consent-step') {
				void press(control, { source: 'dialog', value }, view);
				return;
			}
			draftView ??= view ?? getState().view;
			draft.set(control, value);
			notify();
		}),
	};
};
