/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2–§4.6): the banner's once-per-page lifecycle, the
 * settings draft and the view it was made in, press routing, rights and
 * their two-step lift, persistent links, labelled rows, deliveries and
 * render-check binding. Frameworks wrap it in their own reactivity (a
 * store, a signal, `useSyncExternalStore`) and render its state.
 */

import { bindControl, observeDelivery } from './envelope-binding';
import type { BindingSession } from './envelope-binding';
import {
	containerLayout,
	createSurfaceText,
	deliveredBy,
	ENGLISH_SURFACE_TEXT,
	resolveSurfaceContainer,
	settingsLinkDeliveries,
	surfaceActions,
	surfaceLinks,
	surfaceRows,
} from './envelope-surface';
import type {
	SurfaceAction,
	SurfaceActions,
	SurfaceContainer,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLinks,
	SurfaceNotice,
	SurfaceRow,
	SurfaceText,
	SurfaceWording,
} from './envelope-surface';

export type SurfaceSource = 'banner' | 'dialog' | 'widget' | 'custom-ui';

export interface SurfacePressOptions {
	source?: SurfaceSource;
	value?: boolean;
	lift?: boolean;
	right?: string;
	/** The revision of the view the person pressed in (§3.4 rule 1). */
	viewRevision?: string;
	/** The envelope the person pressed in. */
	view?: SurfaceEnvelope;
}

export interface SurfaceSaveOptions {
	source?: SurfaceSource;
	viewRevision?: string;
	/** The switches the person changed, by control id. */
	draft?: ReadonlyMap<string, boolean>;
	/** The envelope those switches were changed in. */
	view?: SurfaceEnvelope;
}

export interface SurfacePressResult {
	ok: boolean;
	confirmationRequired?: { control: string };
}

/** The contract-2 session members the controller uses. */
export interface ControllerSession extends BindingSession {
	readonly envelope: SurfaceEnvelope | null;
	readonly view: {
		readonly wording: SurfaceWording;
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
	press: (
		control: string,
		options?: SurfacePressOptions
	) => Promise<SurfacePressResult>;
	set: (control: string, value: boolean) => void;
	save: (options?: SurfaceSaveOptions) => Promise<{ ok: boolean }>;
	acknowledge: (options?: {
		source?: SurfaceSource;
	}) => Promise<{ ok: boolean }>;
	dismiss: (
		how: 'close' | 'continue',
		options?: { source?: SurfaceSource }
	) => Promise<{ ok: boolean }>;
	subscribe: (listener: () => void) => () => void;
}

/** What opens and closes the framework's settings surface. */
export interface SurfaceHost {
	openSettings: () => void;
	closeSettings: () => void;
}

/** A labelled switch row; objection switches follow the purpose rows. */
export interface SurfaceRowView {
	readonly id: string;
	readonly title: string;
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

export interface SurfaceState {
	readonly envelope: SurfaceEnvelope | null;
	readonly text: SurfaceText;
	readonly title: string | undefined;
	readonly description: string | undefined;
	/**
	 * The banner's footer while it is shown: from the first time a first
	 * layer is due until the person answers it, once per page load (§4.3).
	 */
	readonly first: SurfaceActions | null;
	readonly settings: SurfaceActions | null;
	readonly container: SurfaceContainer | null;
	readonly layout: ReturnType<typeof containerLayout> | null;
	readonly rows: readonly SurfaceRow[];
	readonly rowViews: readonly SurfaceRowView[];
	readonly links: SurfaceLinks | null;
	/** Right links, the notice at collection and the signal line shown on every page (§4.2). */
	readonly persistent: {
		readonly rights: readonly SurfaceControl[];
		readonly noticeAtCollection: SurfaceControl | undefined;
		readonly signalStatus: SurfaceControl | undefined;
	};
	/** Each right of an alternative group separately, as settings list them. */
	readonly rightEntries: readonly SurfaceRightEntry[];
	/** Action labels from the wording, when the server sent them. */
	readonly labels: Partial<Record<SurfaceAction, string>>;
	/** The right control whose lift waits for its confirmation. */
	readonly confirm: string | null;
	/** Notice ids and routes each visible surface delivers (§4.6). */
	readonly deliveries: {
		readonly firstLayer: readonly string[];
		readonly persistent: readonly string[];
		readonly settingsLink: readonly string[];
	};
	/** Locked controls the pack sent no text for; nothing is delivered while any is missing. */
	readonly missingLocked: readonly string[];
	readonly noticeHref: string;
	readonly exercisedText: string;
	readonly liftText: string;
	readonly closeText: string;
}

export interface SurfaceController {
	getState: () => SurfaceState;
	subscribe: (listener: () => void) => () => void;
	/** A footer action on the banner (`first`) or in settings. */
	act: (
		action: SurfaceAction,
		layer: 'first' | 'settings',
		host: SurfaceHost
	) => void;
	press: (
		control: string,
		options?: SurfacePressOptions
	) => Promise<SurfacePressResult>;
	/**
	 * A right link's title: exercises the right. An alternative group on the
	 * banner opens settings, which list each right.
	 */
	pressRight: (
		control: string,
		layer: 'first' | 'settings',
		host: SurfaceHost,
		right?: string
	) => void;
	/** The separate "allow again" action; a two-step right asks for confirmation first. */
	lift: (control: string, right?: string) => void;
	/** Close: `session.dismiss('close')`. */
	close: () => void;
	/** A switch row: objection and step switches press at once, others stage in the draft. */
	toggle: (control: string, value: boolean) => void;
	cancelConfirm: () => void;
	bind: (control: string, element: Element) => () => void;
	/** Marks `targets` delivered, once each, when `element` is visible for a frame. */
	observe: (element: Element, targets: readonly string[]) => () => void;
	setViewportWidth: (width: number) => void;
}

const LIFT_WINDOW_MS = 15 * 60 * 1000;
const ANSWERS_FIRST_LAYER = new Set([
	'accept-all',
	'reject-all',
	'acknowledge',
	'close',
]);

// oxlint-disable-next-line max-lines-per-function -- One closure over the session, its draft and listeners.
export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: {
		viewportWidth?: number;
		now?: () => number;
		setTimer?: (run: () => void, ms: number) => unknown;
	} = {}
): SurfaceController {
	const now = options.now ?? Date.now;
	const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
	const draft = new Map<string, boolean>();
	let draftView: SurfaceEnvelope | null = null;
	const delivered = new Set<string>();
	const listeners = new Set<() => void>();
	let width = options.viewportWidth ?? 1024;
	let pending: { control: string; until: number } | null = null;
	// The banner: unseen, shown until answered, then done for this page load
	// and this policy (§4.3).
	let banner: {
		phase: 'unseen' | 'open' | 'done';
		policy: string | undefined;
		actions: SurfaceActions | null;
	} = { actions: null, phase: 'unseen', policy: undefined };
	let cached: SurfaceState | null = null;
	let cachedFrom: { envelope: unknown; view: unknown } | null = null;
	let unsubscribe: (() => void) | null = null;

	const notify = function notify(): void {
		cached = null;
		for (const listener of listeners) {
			listener();
		}
	};

	const answered = function answered(): void {
		banner = { ...banner, phase: 'done' };
		notify();
	};

	const rowView = function rowView(
		text: SurfaceText,
		row: SurfaceRow
	): SurfaceRowView {
		const { control } = row;
		return {
			checked: row.checked,
			children: row.children.map((child) => rowView(text, child)),
			disabled: row.disabled,
			id: control.id,
			note: row.needsGuardian
				? (text.slot('note.needs-guardian')?.text ??
					ENGLISH_SURFACE_TEXT.needsGuardian)
				: undefined,
			title: text.label(control, control.operation ?? control.id),
		};
	};

	const firstLayer = function firstLayer(
		env: SurfaceEnvelope | null
	): SurfaceActions | null {
		const policy = session.view?.policy.hash;
		if (banner.policy !== policy) {
			banner = { actions: null, phase: 'unseen', policy };
		}
		if (env !== null && env.firstLayer !== 'none' && banner.phase !== 'done') {
			banner = {
				...banner,
				actions: surfaceActions(env, 'first'),
				phase: 'open',
			};
		}
		return banner.phase === 'open' ? banner.actions : null;
	};

	const placedPersistent = (control: SurfaceControl): boolean =>
		(control.rights ?? []).some((id) =>
			session.view?.policy.rights
				?.find((r) => r.id === id)
				?.placement.includes('persistent-link')
		);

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
		const text = createSurfaceText(session.view?.wording);
		const first = firstLayer(env);
		const settings = env ? surfaceActions(env, 'settings') : null;
		const labels: Partial<Record<SurfaceAction, string>> = {};
		for (const actions of [settings, first]) {
			for (const [action, id] of Object.entries(actions?.controls ?? {})) {
				const label = text.slot(`control.${id}`)?.text;
				if (label !== undefined) {
					labels[action as SurfaceAction] = label;
				}
			}
		}
		const notices = session.view?.policy.notices ?? [];
		const links = env ? surfaceLinks(env) : null;
		const persistentNotices =
			env && links?.noticeAtCollection
				? deliveredBy(env, notices, 'persistent-link')
				: [];
		const rows = env ? surfaceRows(env, draft) : [];
		const container = env ? resolveSurfaceContainer(env, width) : null;
		const legal = session.view?.legalLinks ?? {};
		const missingLocked = (env?.controls ?? [])
			.filter((c) => c.locked && text.label(c) === '')
			.map((c) => c.id);
		if (pending && now() > pending.until) {
			pending = null;
		}
		const deliveries =
			missingLocked.length > 0 || !env
				? { firstLayer: [], persistent: [], settingsLink: [] }
				: {
						firstLayer: [
							...deliveredBy(env, notices, 'first-layer'),
							...persistentNotices,
						],
						persistent: persistentNotices,
						settingsLink: [
							...settingsLinkDeliveries(env, notices),
							...deliveredBy(env, notices, 'persistent-link'),
						],
					};
		return {
			closeText: text.slot('control.close')?.text ?? 'Close',
			confirm: pending?.control ?? null,
			container,
			deliveries,
			description: text.slot('firstLayer.description')?.text,
			envelope: env,
			exercisedText:
				text.slot('status.exercised')?.text ?? ENGLISH_SURFACE_TEXT.exercised,
			first,
			labels,
			layout: container ? containerLayout(container) : null,
			liftText: text.slot('control.lift')?.text ?? 'Allow again',
			links,
			missingLocked,
			noticeHref:
				(links?.noticeAtCollection && legal[links.noticeAtCollection.id]) ??
				legal.privacyPolicy ??
				'#',
			persistent: {
				noticeAtCollection: links?.noticeAtCollection,
				rights: (links?.rights ?? []).filter(placedPersistent),
				signalStatus: links?.signalStatus,
			},
			rightEntries: rightEntriesOf(text, links),
			rowViews: [
				...rows.map((row) => rowView(text, row)),
				...(links?.objections ?? []).map((c) => ({
					checked: c.value === true,
					children: [],
					disabled: c.disabled === true,
					id: c.id,
					note: undefined,
					title: text.label(c, c.operation ?? c.id),
				})),
			],
			rows,
			settings,
			text,
			title: text.slot('firstLayer.title')?.text,
		};
	};

	// The same envelope and view give the same state object, subscribed or
	// not, so a framework can compare snapshots by identity.
	const getState = (): SurfaceState => {
		const { envelope, view } = session;
		if (
			cached === null ||
			cachedFrom?.envelope !== envelope ||
			cachedFrom.view !== view
		) {
			cached = compute();
			cachedFrom = { envelope, view };
			if (cached.missingLocked.length > 0) {
				console.error(
					`@inth/sdk: no pack wording for locked controls ${cached.missingLocked.join(', ')}; their notices are not delivered.`
				);
			}
		}
		return cached;
	};

	/** The view revision and envelope the person pressed in. */
	const seen = (): Pick<SurfacePressOptions, 'view' | 'viewRevision'> => {
		const env = getState().envelope;
		const revision = env?.controls[0]?.viewRevision;
		if (!env) {
			return {};
		}
		return revision === undefined
			? { view: env }
			: { view: env, viewRevision: revision };
	};

	const press = async function press(
		control: string,
		pressOptions: SurfacePressOptions = {}
	): Promise<SurfacePressResult> {
		const kind = getState().envelope?.controls.find(
			(c) => c.id === control
		)?.kind;
		const result = await session.press(control, { ...seen(), ...pressOptions });
		if (result.ok && result.confirmationRequired) {
			const opened = {
				control: result.confirmationRequired.control,
				until: now() + LIFT_WINDOW_MS,
			};
			pending = opened;
			setTimer(() => {
				if (pending === opened) {
					pending = null;
					notify();
				}
			}, LIFT_WINDOW_MS);
			notify();
		} else if (result.ok && pressOptions.lift === true && pending) {
			pending = null;
			notify();
		}
		if (result.ok && kind !== undefined && ANSWERS_FIRST_LAYER.has(kind)) {
			answered();
		}
		return result;
	};

	const settle = async function settle(
		result: Promise<{ ok: boolean }>,
		host: SurfaceHost
	): Promise<void> {
		if ((await result).ok) {
			draft.clear();
			draftView = null;
			host.closeSettings();
			answered();
		}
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

	return {
		act(action, layer, host) {
			const state = getState();
			const id = (layer === 'first' ? state.first : state.settings)?.controls[
				action
			];
			const source = layer === 'first' ? 'banner' : 'dialog';
			if (action === 'customize') {
				host.openSettings();
				if (id !== undefined) {
					void press(id, { source });
				}
			} else if (action === 'save') {
				const { viewRevision } = seen();
				const saving: SurfaceSaveOptions = { draft: new Map(draft), source };
				if (draftView) {
					saving.view = draftView;
				}
				if (viewRevision !== undefined) {
					saving.viewRevision = viewRevision;
				}
				void settle(session.save(saving), host);
			} else if (action === 'dismiss') {
				void after(session.acknowledge({ source }));
			} else if (id !== undefined && layer === 'settings') {
				void settle(press(id, { source }), host);
			} else if (id !== undefined) {
				void press(id, { source });
			}
		},
		bind: (control, element) => bindControl(session, control, element),
		cancelConfirm() {
			pending = null;
			notify();
		},
		close() {
			void after(session.dismiss('close', { source: 'banner' }));
		},
		getState,
		lift(control, right) {
			void press(
				control,
				right
					? { lift: true, right, source: 'dialog' }
					: { lift: true, source: 'dialog' }
			);
		},
		observe(element, targets) {
			return observeDelivery(
				{
					markDelivered(target) {
						if (!delivered.has(target)) {
							delivered.add(target);
							session.markDelivered(target);
						}
					},
				},
				element,
				targets
			);
		},
		press,
		pressRight(control, layer, host, right) {
			const entry = getState().envelope?.controls.find((c) => c.id === control);
			if (right === undefined && (entry?.rights?.length ?? 0) > 1) {
				host.openSettings();
				return;
			}
			const source = layer === 'first' ? 'banner' : 'dialog';
			void press(control, right ? { right, source } : { source });
		},
		setViewportWidth(next) {
			const env = session.envelope;
			const changed =
				env !== null &&
				resolveSurfaceContainer(env, next) !==
					resolveSurfaceContainer(env, width);
			width = next;
			if (changed) {
				notify();
			}
		},
		subscribe(listener) {
			listeners.add(listener);
			unsubscribe ??= session.subscribe(notify);
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					unsubscribe?.();
					unsubscribe = null;
				}
			};
		},
		toggle(control, value) {
			const kind = session.envelope?.controls.find(
				(c) => c.id === control
			)?.kind;
			if (kind === 'objection-switch' || kind === 'consent-step') {
				void press(control, { source: 'dialog', value });
				return;
			}
			draftView ??= session.envelope;
			draft.set(control, value);
			// Until core's save takes `draft` (on #9), it commits what `set` staged.
			session.set(control, value);
			notify();
		},
	};
};
