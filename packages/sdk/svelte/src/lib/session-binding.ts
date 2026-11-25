/**
 * What the stock components read to find a contract-2 session, and the
 * `use:sessionControl` action that binds a rendered part to its envelope
 * control and delivers the notices it carries (impl/sdk.md §4.6). The
 * renderers and the controller come from `setConsentSession`, so a
 * contract-1 page loads none of them.
 */
import type { PresentationAction } from '@inth/sdk/engine';
import type { resolveActionAppearance, Theme } from '@inth/sdk/ui/theme';
import { createDomAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type { SurfaceAdapter } from '@inth/sdk/ui/utils/envelope-binding';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceHost,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { getContext, setContext } from 'svelte';
import type { Component } from 'svelte';
import type { Action } from 'svelte/action';

const SESSION_CONTEXT_KEY = Symbol('inth-consent-session');
const SOURCE_CONTEXT_KEY = Symbol('inth-consent-session-source');
const HOST_CONTEXT_KEY = Symbol('inth-consent-session-host');

/** The contract-2 session members the stock components use. */
export interface SvelteConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

/** The surface a stock part sits on: the banner or settings. */
export type SessionLayerSource = Extract<SurfaceSource, 'banner' | 'dialog'>;

/** One look for a `weight: 'equal'` group (§4.6). */
export interface EqualWeight {
	/** The class that sizes a group holding equal actions alike. */
	groupClass: (group: readonly string[]) => string | undefined;
	/** The variant and mode every equal action renders with. */
	shared: (
		action: string
	) => ReturnType<typeof resolveActionAppearance> | undefined;
}

/** The contract-2 renderers `setConsentSession` hands the stock components. */
export interface SessionParts {
	/** The envelope's links on the banner (`first`) or in settings. */
	Links: Component<{ surface: SessionSurface; layer: 'first' | 'settings' }>;
	/** The links required on every page, with the session's stylesheet. */
	RequiredLinks: Component<{ store: SessionStore }>;
	equalWeight: (
		actions: { equal?: readonly string[]; primaryActions: readonly string[] },
		theme: Theme | undefined
	) => EqualWeight;
}

/** What `setConsentSession` puts in context. */
export interface SessionStore {
	readonly session: SvelteConsentSession;
	readonly controller: SurfaceController;
	readonly parts: SessionParts;
	/** Reactive: reading it subscribes the caller to the session. */
	readonly state: SurfaceState;
	/** The state the page last rendered: actions carry its view (§3.4 rule 3). */
	readonly rendered: SurfaceState;
	/** Opens and closes the provider's settings dialog. */
	host: SurfaceHost;
}

/**
 * The controller's state and its actions for a stock component, each bound
 * to the view the page rendered.
 */
export interface SessionSurface {
	readonly store: SessionStore;
	readonly session: SvelteConsentSession;
	readonly parts: SessionParts;
	/** Reactive: reading it subscribes the caller to the session. */
	readonly state: SurfaceState;
	/** The session's one `has()` (§3.5), re-run on every session change. */
	has: (target: unknown) => boolean;
	act: (action: PresentationAction, source: SessionLayerSource) => void;
	press: (
		control: string,
		options?: { source?: SurfaceSource; value?: boolean }
	) => void;
	/** A right link's title; `widget` for the required links, `custom-ui` for headless parts. */
	pressRight: (control: string, source: SurfaceSource, right?: string) => void;
	lift: (control: string, right?: string) => void;
	confirmLift: () => void;
	cancelLift: () => void;
	close: () => void;
	toggle: (control: string, value: boolean) => void;
	openSettings: () => void;
	/** Escape or Cancel on settings: drops the draft, records nothing. */
	closeSettings: () => void;
	bind: (control: string, element: Element) => () => void;
	observe: (carrier: CarrierId, element: Element) => () => void;
}

export const setSessionStore = function setSessionStore(
	store: SessionStore
): void {
	setContext(SESSION_CONTEXT_KEY, store);
};

/** The session set by `setConsentSession`, or `null` outside one (contract 1). */
export const getSessionStore = function getSessionStore(): SessionStore | null {
	return getContext<SessionStore | undefined>(SESSION_CONTEXT_KEY) ?? null;
};

/** Lets a session set below the provider reach it, for the required links. */
export interface SessionHostRegistry {
	attach: (store: SessionStore) => () => void;
}

export const setSessionHostRegistry = function setSessionHostRegistry(
	registry: SessionHostRegistry
): void {
	setContext(HOST_CONTEXT_KEY, registry);
};

export const getSessionHostRegistry =
	function getSessionHostRegistry(): SessionHostRegistry | null {
		return (
			getContext<SessionHostRegistry | undefined>(HOST_CONTEXT_KEY) ?? null
		);
	};

const layerOf = (source: SurfaceSource) =>
	source === 'banner' ? 'first' : 'settings';

const surfaces = new WeakMap<SessionStore, SessionSurface>();

export const sessionSurface = function sessionSurface(
	store: SessionStore
): SessionSurface {
	const known = surfaces.get(store);
	if (known) {
		return known;
	}
	const { controller } = store;
	const host: SurfaceHost = {
		closeSettings: () => store.host.closeSettings(),
		openSettings: () => store.host.openSettings(),
	};
	const view = () => store.rendered.view;
	const bannerView = () => store.rendered.banner?.view ?? store.rendered.view;
	const surface: SessionSurface = {
		act: (action, source) =>
			controller.act(
				action,
				layerOf(source),
				host,
				source === 'banner' ? bannerView() : view()
			),
		bind: (control, element) => controller.bind(control, element),
		cancelLift: () => controller.cancelLift(),
		close: () => controller.close(bannerView()),
		closeSettings: () => controller.closeSettings(host),
		confirmLift: () => {
			void controller.confirmLift();
		},
		has(target) {
			void store.state;
			return store.session.has(target);
		},
		lift: (control, right) => controller.lift(control, right, view()),
		observe: (carrier, element) => controller.observe(carrier, element),
		openSettings: host.openSettings,
		get parts() {
			return store.parts;
		},
		press(control, options) {
			void controller.press(
				control,
				options,
				options?.source === 'banner' ? bannerView() : view()
			);
		},
		pressRight(control, source, right) {
			const entry = view()?.envelope.controls.find((c) => c.id === control);
			// The controller's pressRight records only banner and dialog sources.
			if (
				source === 'banner' ||
				source === 'dialog' ||
				right !== undefined ||
				(entry?.rights?.length ?? 0) > 1
			) {
				controller.pressRight(control, layerOf(source), host, right, view());
				return;
			}
			void controller.press(control, { source }, view());
		},
		get session() {
			return store.session;
		},
		get state() {
			return store.state;
		},
		store,
		toggle: (control, value) => controller.toggle(control, value, view()),
	};
	surfaces.set(store, surface);
	return surface;
};

/** The session surface for a stock component, or `null` outside a session. */
export const getSessionSurface =
	function getSessionSurface(): SessionSurface | null {
		const store = getSessionStore();
		return store ? sessionSurface(store) : null;
	};

/** Marks the parts below the calling component as on the banner or in settings. */
export const setSessionSource = function setSessionSource(
	source: SessionLayerSource
): void {
	setContext(SOURCE_CONTEXT_KEY, source);
};

export const getSessionSource = function getSessionSource():
	| SessionLayerSource
	| undefined {
	return getContext<SessionLayerSource | undefined>(SOURCE_CONTEXT_KEY);
};

export interface SessionControlParams {
	surface: Pick<SessionSurface, 'bind' | 'observe'> | null | undefined;
	/** The envelope control to bind, or `surface` for a surface root. */
	control?: string | undefined;
	/** The notices this element carries, delivered once it is visible (§4.6). */
	carrier?: CarrierId | undefined;
}

const attachControl = function attachControl(
	node: Element,
	params: SessionControlParams | undefined
): () => void {
	const surface = params?.surface;
	if (!surface) {
		return () => undefined;
	}
	const release = [
		params.control === undefined
			? undefined
			: surface.bind(params.control, node),
		params.carrier === undefined
			? undefined
			: surface.observe(params.carrier, node),
	];
	return () => {
		for (const stop of release) {
			stop?.();
		}
	};
};

/**
 * Binds an element to an envelope control for the render check and, with
 * `carrier`, delivers that carrier's notices once the element has been
 * half visible for a frame (§4.6). For a primitive's element, use it as
 * `action={[sessionControl, params]}` (the prop applies it with `use:`).
 */
export const sessionControl: Action<
	Element,
	SessionControlParams | undefined
> = (node, params) => {
	let current = params;
	let release = attachControl(node, current);
	return {
		destroy() {
			release();
		},
		update(next) {
			if (
				next?.surface === current?.surface &&
				next?.control === current?.control &&
				next?.carrier === current?.carrier
			) {
				return;
			}
			release();
			current = next;
			release = attachControl(node, current);
		},
	};
};

const HALF = 0.5;

const nextFrame = (run: () => void): (() => void) => {
	if (typeof requestAnimationFrame === 'function') {
		const id = requestAnimationFrame(run);
		return () => cancelAnimationFrame(id);
	}
	const id = setTimeout(run, 16);
	return () => clearTimeout(id);
};

/** Whether nothing hides `element` (§4.6 visible: display, visibility, opacity, inert, aria-hidden). */
const rendered = function rendered(element: Element): boolean {
	if (element.closest('[inert],[aria-hidden="true"]')) {
		return false;
	}
	if (typeof element.checkVisibility === 'function') {
		return element.checkVisibility({
			opacityProperty: true,
			visibilityProperty: true,
		});
	}
	for (let at: Element | null = element; at; at = at.parentElement) {
		const style = getComputedStyle(at);
		if (
			style.display === 'none' ||
			style.visibility === 'hidden' ||
			style.opacity === '0'
		) {
			return false;
		}
	}
	return true;
};

/**
 * The controller's DOM adapter, except that an element half in view but
 * not yet rendered, such as a banner fading in, is checked again every
 * frame until it renders or leaves the viewport. The intersection does not
 * change while it fades in, so nothing else would check it again.
 */
export const createSessionAdapter =
	function createSessionAdapter(): SurfaceAdapter {
		return {
			...createDomAdapter(),
			observeVisible(element, visible) {
				if (typeof IntersectionObserver === 'undefined') {
					return () => undefined;
				}
				let ratio = 0;
				let cancelFrame: (() => void) | undefined;
				const check = () => {
					cancelFrame = undefined;
					if (!element.isConnected || ratio < HALF) {
						return;
					}
					if (rendered(element)) {
						// oxlint-disable-next-line no-use-before-define -- Assigned before any frame runs.
						observer.disconnect();
						visible();
						return;
					}
					cancelFrame = nextFrame(check);
				};
				const observer = new IntersectionObserver(
					(entries) => {
						ratio = entries.at(-1)?.intersectionRatio ?? ratio;
						cancelFrame?.();
						cancelFrame = ratio >= HALF ? nextFrame(check) : undefined;
					},
					{ threshold: HALF }
				);
				observer.observe(element);
				return () => {
					cancelFrame?.();
					observer.disconnect();
				};
			},
		};
	};

const warned = new Set<string>();

/**
 * Reports, once per slot or control, a prop that tried to replace locked
 * text (§4.2 locked controls, §5.3): an error in development, ignored
 * either way.
 */
export const refuseOverride = function refuseOverride(what: string): void {
	const key = `locked:${what}`;
	if (
		warned.has(key) ||
		(typeof process !== 'undefined' && process.env?.NODE_ENV === 'production')
	) {
		return;
	}
	warned.add(key);
	console.error(
		`@inth/svelte: ${what} is locked; the pack's text stays and the override is ignored.`
	);
};

/** One development warning per legacy API that now maps onto the session (§4.5). */
export const warnSessionDeprecation = function warnSessionDeprecation(
	api: string,
	replacement: string
): void {
	if (
		warned.has(api) ||
		(typeof process !== 'undefined' && process.env?.NODE_ENV === 'production')
	) {
		return;
	}
	warned.add(api);
	console.warn(
		`@inth/svelte: ${api} is deprecated under a contract-2 session; use ${replacement}.`
	);
};
