import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
	SurfacePressResult,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import {
	panelClose,
	panelLegalLinks,
	panelNoticeAction,
	panelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { createHeldRightPresses } from '@inth/sdk/ui/utils/held-right-presses';
import { equalWeight, NO_SURFACE_HOST } from '@inth/sdk/ui/utils/surface-parts';
import { onDestroy } from 'svelte';
import { createSubscriber } from 'svelte/reactivity';

import SessionCategoryGroup from './components/parts/session-category-group.svelte';
import SessionRightsRows from './components/parts/session-rights-rows.svelte';
import SessionLinks from './components/session-links.svelte';
import SessionRequiredLinks from './components/session-required-links.svelte';
import { isFirstPaintSession } from './first-paint-session';
import {
	getSessionHostRegistry,
	getSessionStore,
	sessionSurface,
	setSessionStore,
} from './session-binding';
import type {
	SessionParts,
	SessionStore,
	SvelteConsentSession,
} from './session-binding';

export type { SvelteConsentSession } from './session-binding';

/** One envelope control with its text and the actions a custom part needs. */
export interface SessionControl {
	readonly control: SurfaceControl;
	/** The policy's text; `null` for a locked control with none. */
	readonly label: SurfaceLabel | null;
	/** For a switch: on, counting an edit staged in settings. */
	readonly checked: boolean | undefined;
	/**
	 * Presses the control with the view the page rendered. A settings switch
	 * stages in the stock draft that Save commits; objection and step
	 * switches, links and buttons act at once.
	 */
	press: (options?: { value?: boolean; source?: SurfaceSource }) => void;
	/** Binds an element for the render check; returns what unbinds it. */
	attach: (element: Element) => () => void;
}

/**
 * The live policies session with reactive reads. Reading a field in a
 * template, `$derived` or `$effect` re-runs it on every session change.
 */
export interface ConsentSessionStore {
	readonly session: SvelteConsentSession;
	/** The current envelope, or `null` before the policy arrives. */
	readonly envelope: SurfaceEnvelope | null;
	/** `none`, `notice` or `choice`. */
	readonly firstLayer: SurfaceEnvelope['firstLayer'];
	/** The session's one `has()` (impl/sdk.md §3.5). */
	has: (target: unknown) => boolean;
	/** One envelope control by id, or `undefined` when the envelope does not offer it. */
	control: (id: string) => SessionControl | undefined;
	/** A wording slot, formatted, or `null`. */
	text: (slot: string) => SurfaceLabel | null;
}

const DRAFT_KINDS = new Set([
	'purpose-switch',
	'operation-switch',
	'separate-switch',
]);

const findRow = function findRow(
	rows: readonly SurfaceRowView[],
	id: string
): boolean | undefined {
	for (const row of rows) {
		if (row.id === id) {
			return row.checked;
		}
		const nested = findRow(row.children, id);
		if (nested !== undefined) {
			return nested;
		}
	}
	return undefined;
};

const PARTS: SessionParts = {
	CategoryGroup: SessionCategoryGroup,
	Links: SessionLinks,
	RequiredLinks: SessionRequiredLinks,
	RightsRows: SessionRightsRows,
	close: panelClose,
	equalWeight: (actions, theme) =>
		equalWeight(actions as Parameters<typeof equalWeight>[0], theme),
	legalLinks: panelLegalLinks,
	noticeAction: panelNoticeAction,
	vendorSheet: panelVendorSheet,
};

const NO_HOST: SurfaceHost = NO_SURFACE_HOST;

const PENDING_PRESS: Promise<SurfacePressResult> = Promise.resolve({
	ok: false,
	reason: 'policy-pending',
});

/** Empty session standing in before `runtime.start()` creates the live `ConsentSession`. */
const EMPTY_SESSION: SvelteConsentSession = {
	acknowledge: () => PENDING_PRESS,
	bind: () => () => undefined,
	cancel: () => undefined,
	capture: () => null,
	confirm: () => PENDING_PRESS,
	dismiss: () => PENDING_PRESS,
	envelope: null,
	has: () => false,
	markDelivered: () => undefined,
	pendingOptBackIns: [],
	press: () => PENDING_PRESS,
	save: () => PENDING_PRESS,
	slotText: () => null,
	subscribe: () => () => undefined,
	view: null,
};

const stores = new WeakMap<SessionStore, ConsentSessionStore>();

const publicStore = function publicStore(
	store: SessionStore
): ConsentSessionStore {
	const known = stores.get(store);
	if (known) {
		return known;
	}
	const surface = sessionSurface(store);
	const control = (id: string): SessionControl | undefined => {
		const { state } = store;
		const entry = state.envelope?.controls.find((c) => c.id === id);
		if (!entry) {
			return undefined;
		}
		const checked =
			entry.value === undefined
				? undefined
				: (findRow(state.rowViews, id) ?? entry.value === true);
		return {
			attach: (element) => store.controller.bind(id, element),
			checked,
			control: entry,
			label: state.text.labelOf(entry),
			press(options = {}) {
				// The banner's set while the banner shows this control, else settings'.
				const actions = surface
					.actions(
						entry.layer === 'first' && store.rendered.banner
							? 'banner'
							: 'dialog'
					)
					.as(options.source ?? 'custom-ui');
				if (entry.value !== undefined) {
					const value = options.value ?? !checked;
					if (DRAFT_KINDS.has(entry.kind)) {
						actions.toggle(id, value);
					} else {
						void actions.press(id, { value });
					}
				} else if (entry.kind === 'right-link') {
					actions.pressRight(id, surface.host);
				} else if (entry.kind === 'close') {
					actions.close();
				} else if (entry.kind === 'acknowledge') {
					actions.act('dismiss', surface.host);
				} else if (entry.kind === 'settings-link') {
					surface.openSettings();
				} else {
					void actions.press(id);
				}
			},
		};
	};
	const created: ConsentSessionStore = {
		control,
		get envelope() {
			return store.state.envelope;
		},
		get firstLayer() {
			return store.state.envelope?.firstLayer ?? 'none';
		},
		has: surface.has,
		get session() {
			return store.session;
		},
		text: (slot) => store.state.text.slot(slot),
	};
	stores.set(store, created);
	return created;
};

/**
 * Dynamic session store owned by `ProviderView`. Starts with an optional
 * initial session (for SSR / first-paint) or an empty stand-in, and swaps
 * cleanly onto the live `ConsentSession` once the kernel creates it.
 *
 * @internal
 */
export interface DynamicSessionStore {
	readonly store: SessionStore;
	attach: (next: SvelteConsentSession | null) => void;
	dispose: () => void;
}

/**
 * @param wake - Starts the live session, or the deferred engine behind it,
 * when a right is pressed on the first paint.
 * @internal
 */
export const createDynamicSessionStore = function createDynamicSessionStore(
	initialSession: SvelteConsentSession | null = null,
	fallbackHas?: (target: unknown) => boolean,
	wake?: () => void
): DynamicSessionStore {
	let activeSession: SvelteConsentSession =
		initialSession ??
		(fallbackHas ? { ...EMPTY_SESSION, has: fallbackHas } : EMPTY_SESSION);
	let controller: SurfaceController = createSurfaceController(activeSession);
	let notify: (() => void) | null = null;
	let unsubController: (() => void) | null = null;
	let unsubReplay: (() => void) | null = null;
	let rendered = controller.getState();
	// A right pressed on the first paint records nothing there: it waits
	// for the live session's envelope.
	const heldRights = createHeldRightPresses({ onHold: wake });
	const shown = <State extends SurfaceState>(state: State): State =>
		isFirstPaintSession(activeSession) ? heldRights.holdOn(state) : state;
	const replayHeldRights = (): void => {
		unsubReplay?.();
		unsubReplay = null;
		if (heldRights.size === 0 || isFirstPaintSession(activeSession)) {
			return;
		}
		heldRights.replay(controller.getState());
		if (heldRights.size > 0) {
			const waiting = controller;
			unsubReplay = waiting.subscribe(() => {
				heldRights.replay(waiting.getState());
				if (heldRights.size === 0) {
					unsubReplay?.();
					unsubReplay = null;
				}
			});
		}
	};

	const subscribeInner = () => {
		unsubController?.();
		unsubController = notify ? controller.subscribe(notify) : null;
	};

	const track = createSubscriber((update) => {
		notify = update;
		subscribeInner();
		return () => {
			unsubController?.();
			unsubController = null;
			notify = null;
		};
	});

	const store: SessionStore = {
		get controller() {
			return controller;
		},
		host: NO_HOST,
		parts: PARTS,
		get rendered() {
			return shown(rendered);
		},
		get session() {
			return activeSession;
		},
		get state() {
			track();
			return shown(controller.getState());
		},
	};

	$effect(() => {
		rendered = store.state;
	});

	const attach = (next: SvelteConsentSession | null): void => {
		const target: SvelteConsentSession =
			next ??
			(fallbackHas ? { ...EMPTY_SESSION, has: fallbackHas } : EMPTY_SESSION);
		if (target === activeSession) {
			return;
		}
		unsubReplay?.();
		unsubReplay = null;
		unsubController?.();
		unsubController = null;
		controller.dispose();
		activeSession = target;
		controller = createSurfaceController(activeSession);
		rendered = controller.getState();
		subscribeInner();
		replayHeldRights();
		notify?.();
	};

	const dispose = (): void => {
		unsubReplay?.();
		unsubReplay = null;
		unsubController?.();
		unsubController = null;
		controller.dispose();
	};

	return { attach, dispose, store };
};

/**
 * Renders the stock components below the calling component from a custom
 * policies session's envelope (impl/sdk.md §4.2). Call it while a component
 * initialises, inside or around `InthProvider`.
 *
 * `<InthProvider>` automatically wires its own policies session, so most apps
 * do not need to call `setConsentSession` manually.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { setConsentSession } from '@inth/svelte';
 *   let { session, children } = $props();
 *   setConsentSession(session);
 * </script>
 * ```
 */
export const setConsentSession = function setConsentSession(
	session: SvelteConsentSession
): ConsentSessionStore {
	const controller = createSurfaceController(session);
	const track = createSubscriber((update) => controller.subscribe(update));
	let rendered = controller.getState();
	const store: SessionStore = {
		controller,
		host: NO_HOST,
		parts: PARTS,
		get rendered() {
			return rendered;
		},
		session,
		get state() {
			track();
			return controller.getState();
		},
	};
	// Effects run once the page shows the state they read.
	$effect(() => {
		rendered = store.state;
	});
	setSessionStore(store);
	const detach = getSessionHostRegistry()?.attach(store);
	onDestroy(() => {
		detach?.();
		controller.dispose();
	});
	return publicStore(store);
};

/**
 * Level 0 (impl/sdk.md §4.4): the active policies session store, or `null`
 * outside `<InthProvider>` / `setConsentSession`.
 */
export const getConsentSession =
	function getConsentSession(): ConsentSessionStore | null {
		const store = getSessionStore();
		return store ? publicStore(store) : null;
	};
