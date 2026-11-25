/**
 * The behaviour every framework's stock UI shares on a contract-2 session
 * (impl/sdk.md §4.2, §4.6): the settings draft, press routing, the two-step
 * lift window, labelled rows and links, deliveries and render-check
 * binding. Frameworks wrap it in their own reactivity (a store, a signal,
 * `useSyncExternalStore`) and render its state with their components.
 */

import { bindControl, observeDelivery } from './envelope-binding';
import type { BindingSession } from './envelope-binding';
import {
	containerLayout,
	createSurfaceText,
	deliveredBy,
	ENGLISH_SURFACE_TEXT,
	resolveSurfaceContainer,
	SAVE_CONTROL,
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
		readonly policy: { readonly notices: readonly SurfaceNotice[] };
		readonly legalLinks: Readonly<Record<string, string>>;
	} | null;
	press: (
		control: string,
		options?: SurfacePressOptions
	) => Promise<SurfacePressResult>;
	set: (control: string, value: boolean) => void;
	save: (options?: { source?: SurfaceSource }) => Promise<{ ok: boolean }>;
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

export interface SurfaceState {
	readonly envelope: SurfaceEnvelope | null;
	readonly text: SurfaceText;
	readonly title: string | undefined;
	readonly description: string | undefined;
	/** First-layer footer, `null` while no first layer is due. */
	readonly first: SurfaceActions | null;
	readonly settings: SurfaceActions | null;
	readonly container: SurfaceContainer | null;
	readonly layout: ReturnType<typeof containerLayout> | null;
	readonly rows: readonly SurfaceRow[];
	readonly rowViews: readonly SurfaceRowView[];
	readonly links: SurfaceLinks | null;
	/** Action labels from the wording, when the server sent them. */
	readonly labels: Partial<Record<SurfaceAction, string>>;
	/** The right control waiting for step 2 of a two-step lift. */
	readonly confirm: string | null;
	/** Notice ids and routes each visible surface delivers (§4.6). */
	readonly deliveries: {
		readonly firstLayer: readonly string[];
		readonly persistent: readonly string[];
		readonly settingsLink: readonly string[];
	};
	/** The notice-at-collection link's target. */
	readonly noticeHref: string;
	/** "Request honored" next to an exercised right. */
	readonly exercisedText: string;
}

export interface SurfaceController {
	getState: () => SurfaceState;
	subscribe: (listener: () => void) => () => void;
	/** A footer action on the banner (`first`) or in settings. */
	act: (action: SurfaceAction, layer: 'first' | 'settings', host: SurfaceHost) => void;
	press: (control: string, options?: SurfacePressOptions) => Promise<SurfacePressResult>;
	/** A right link: exercise it, or lift it in settings; on the banner an exercised right opens settings. */
	pressRight: (control: string, layer: 'first' | 'settings', host: SurfaceHost) => void;
	/** A switch row: objection and step switches press at once, others stage in the draft. */
	toggle: (control: string, value: boolean) => void;
	cancelConfirm: () => void;
	bind: (control: string, element: Element) => () => void;
	/** Marks `targets` delivered, once each, when `element` is visible. */
	observe: (element: Element, targets: readonly string[]) => () => void;
	setViewportWidth: (width: number) => void;
}

const LIFT_WINDOW_MS = 15 * 60 * 1000;

// oxlint-disable-next-line max-lines-per-function -- One closure over the session, its draft and listeners.
export const createSurfaceController = function createSurfaceController(
	session: ControllerSession,
	options: { viewportWidth?: number; now?: () => number } = {}
): SurfaceController {
	const now = options.now ?? Date.now;
	const draft = new Map<string, boolean>();
	const delivered = new Set<string>();
	const listeners = new Set<() => void>();
	let width = options.viewportWidth ?? 1024;
	let pending: { control: string; until: number } | null = null;
	let cached: SurfaceState | null = null;
	let unsubscribe: (() => void) | null = null;

	const notify = function notify(): void {
		cached = null;
		for (const listener of listeners) {
			listener();
		}
	};

	const rowView = function rowView(text: SurfaceText, row: SurfaceRow): SurfaceRowView {
		const { control } = row;
		return {
			checked: row.checked,
			children: row.children.map((child) => rowView(text, child)),
			disabled: row.disabled,
			id: control.id,
			note: row.needsGuardian
				? (text.slot('note.needs-guardian')?.text ?? ENGLISH_SURFACE_TEXT.needsGuardian)
				: undefined,
			title: text.label(control, control.operation ?? control.id),
		};
	};

	const objectionView = (text: SurfaceText, c: SurfaceControl): SurfaceRowView => ({
		checked: c.value === true,
		children: [],
		disabled: c.disabled === true,
		id: c.id,
		note: undefined,
		title: text.label(c, c.operation ?? c.id),
	});

	// oxlint-disable-next-line complexity -- One projection of the envelope.
	const compute = function compute(): SurfaceState {
		const env = session.envelope;
		const text = createSurfaceText(session.view?.wording);
		const first = env && env.firstLayer !== 'none' ? surfaceActions(env, 'first') : null;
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
		const persistent =
			env && links?.noticeAtCollection ? deliveredBy(env, notices, 'persistent-link') : [];
		const rows = env ? surfaceRows(env, draft) : [];
		const container = env ? resolveSurfaceContainer(env, width) : null;
		const legal = session.view?.legalLinks ?? {};
		if (pending && now() > pending.until) {
			pending = null;
		}
		return {
			confirm: pending?.control ?? null,
			container,
			deliveries: {
				firstLayer: env ? [...deliveredBy(env, notices, 'first-layer'), ...persistent] : [],
				persistent,
				settingsLink: env
					? [
							...settingsLinkDeliveries(env, notices),
							...deliveredBy(env, notices, 'persistent-link'),
						]
					: [],
			},
			description: text.slot('firstLayer.description')?.text,
			envelope: env,
			exercisedText: text.slot('status.exercised')?.text ?? ENGLISH_SURFACE_TEXT.exercised,
			first,
			labels,
			layout: container ? containerLayout(container) : null,
			links,
			noticeHref:
				(links?.noticeAtCollection && legal[links.noticeAtCollection.id]) ??
				legal.privacyPolicy ??
				'#',
			rowViews: [
				...rows.map((row) => rowView(text, row)),
				...(links?.objections ?? []).map((c) => objectionView(text, c)),
			],
			rows,
			settings,
			text,
			title: text.slot('firstLayer.title')?.text,
		};
	};

	const press = async function press(
		control: string,
		pressOptions?: SurfacePressOptions
	): Promise<SurfacePressResult> {
		const result = await session.press(control, pressOptions);
		if (result.ok && result.confirmationRequired) {
			pending = { control: result.confirmationRequired.control, until: now() + LIFT_WINDOW_MS };
			notify();
		} else if (result.ok && pressOptions?.lift === true && pending) {
			pending = null;
			notify();
		}
		return result;
	};

	const settle = async function settle(
		result: Promise<{ ok: boolean }>,
		host: SurfaceHost
	): Promise<void> {
		if ((await result).ok) {
			draft.clear();
			host.closeSettings();
			notify();
		}
	};

	// The same envelope and view give the same state object, subscribed or
	// not, so a framework can compare snapshots by identity.
	let cachedFrom: { envelope: unknown; view: unknown } | null = null;
	const getState = (): SurfaceState => {
		const { envelope, view } = session;
		if (cached === null || cachedFrom?.envelope !== envelope || cachedFrom.view !== view) {
			cached = compute();
			cachedFrom = { envelope, view };
		}
		return cached;
	};

	return {
		act(action, layer, host) {
			const state = getState();
			const id = (layer === 'first' ? state.first : state.settings)?.controls[action];
			const source = layer === 'first' ? 'banner' : 'dialog';
			if (action === 'customize') {
				host.openSettings();
			}
			if (action === 'save' || id === SAVE_CONTROL) {
				void settle(session.save({ source }), host);
			} else if (id !== undefined && layer === 'settings') {
				void settle(session.press(id, { source }), host);
			} else if (id !== undefined) {
				void session.press(id, { source });
			}
		},
		bind: (control, element) => bindControl(session, control, element),
		cancelConfirm() {
			pending = null;
			notify();
		},
		getState,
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
		pressRight(control, layer, host) {
			const entry = session.envelope?.controls.find((c) => c.id === control);
			const exercised = (entry?.exercised?.length ?? 0) > 0;
			if (!exercised) {
				void press(control, { source: layer === 'first' ? 'banner' : 'dialog' });
			} else if (layer === 'first') {
				host.openSettings();
			} else {
				void press(control, { lift: true, source: 'dialog' });
			}
		},
		setViewportWidth(next) {
			const env = session.envelope;
			const changed =
				env !== null && resolveSurfaceContainer(env, next) !== resolveSurfaceContainer(env, width);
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
			const kind = session.envelope?.controls.find((c) => c.id === control)?.kind;
			if (kind === 'objection-switch' || kind === 'consent-step') {
				void press(control, { source: 'dialog', value });
				return;
			}
			draft.set(control, value);
			session.set(control, value);
			notify();
		},
	};
};
