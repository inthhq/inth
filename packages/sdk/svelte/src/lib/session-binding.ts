/**
 * What the stock components read to find a contract-2 session, and the
 * `use:sessionControl` action that binds a rendered part to its envelope
 * control and delivers the notices it carries (impl/sdk.md §4.6). The
 * renderers and the controller come from `setConsentSession`, so a
 * contract-1 page loads none of them.
 */
import type {
	AllThemeKeys,
	resolveActionAppearance,
	Theme,
} from '@inth/sdk/ui/theme';
import type {
	ControllerSession,
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	HostLegalLinks,
	PanelClose,
	PanelLegalKey,
	PanelLegalLink,
	PanelNoticeAction,
	PanelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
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

/** The surface a stock part sits on: the banner, the settings dialog or the widget. */
export type SessionLayerSource = Extract<
	SurfaceSource,
	'banner' | 'dialog' | 'widget'
>;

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
	Links: Component<{
		surface: SessionSurface;
		layer: 'first' | 'settings';
		/** Settings' acts are recorded as `dialog` unless the widget shows them. */
		source?: 'dialog' | 'widget';
	}>;
	/** The links required on every page, with the session's stylesheet. */
	RequiredLinks: Component<{ store: SessionStore }>;
	/**
	 * The envelope's settings rows as the Privacy Choices category group
	 * (`envelopePanel`), for the in-place choices and the dialog.
	 */
	CategoryGroup: Component<{
		surface: SessionSurface;
		/** The state to draw: the prompt's held one while it leaves. */
		state?: SurfaceState;
		testIdPrefix: 'consent-banner' | 'consent-dialog';
		idPrefix: string;
		/** Records under this source; settings record `dialog`. */
		source?: SurfaceSource;
		noStyle?: boolean;
		/** Show the note a stale view's refusal leaves above the group. */
		stale?: boolean;
		vendors?: 'accordion' | 'sheet' | 'inline' | 'none';
		/** Show only this category, as a vendor sheet does. */
		only?: string;
		onOpenVendors?: (category: string, opener: string) => void;
		themeKey?: AllThemeKeys;
		vendorTableThemeKey?: AllThemeKeys;
	}>;
	/** The envelope's right links as Privacy Choices rights rows. */
	RightsRows: Component<{
		surface: SessionSurface;
		state?: SurfaceState;
		testIdPrefix: 'consent-banner' | 'consent-dialog';
		idPrefix: string;
		source?: SurfaceSource;
		noStyle?: boolean;
		themeKey?: AllThemeKeys;
		/** Called once a press recorded, for the dialog's "Saved" cue. */
		onRecorded?: () => void;
	}>;
	/** A notice's own action on the banner (`panelNoticeAction`), or `null`. */
	noticeAction: (state: SurfaceState) => PanelNoticeAction | null;
	/** The banner's Close when the envelope offers one (`panelClose`), or `null`. */
	close: (state: SurfaceState) => PanelClose | null;
	/** The words of a category's vendor sheet on a phone (`panelVendorSheet`). */
	vendorSheet: (state: SurfaceState, category: string) => PanelVendorSheet;
	/** The legal links `keys` names, labelled `link.*`, at the session's URLs, else the host's. */
	legalLinks: (
		state: SurfaceState,
		keys: readonly PanelLegalKey[],
		host: HostLegalLinks | undefined,
		sessionLinks: Readonly<Record<string, string>> | undefined
	) => PanelLegalLink[];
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
 * The controller's state for a stock component, and the action sets of the
 * state the page last rendered (§3.4 rule 3).
 */
export interface SessionSurface {
	readonly store: SessionStore;
	readonly session: SvelteConsentSession;
	readonly parts: SessionParts;
	/** Reactive: reading it subscribes the caller to the session. */
	readonly state: SurfaceState;
	/** Opens and closes the provider's settings dialog. */
	readonly host: SurfaceHost;
	/** The session's one `has()` (§3.5), re-run on every session change. */
	has: (target: unknown) => boolean;
	/**
	 * The rendered state's bound actions: the banner's (settings' once it
	 * closed), settings' recorded as `dialog` or as `widget`, or the
	 * required links' (`persistent`, recorded as `widget`). A headless
	 * part takes the set of the layer it acts on and calls `.as('custom-ui')`.
	 */
	actions: (source: SessionLayerSource | 'persistent') => SurfaceBoundActions;
	confirmLift: () => void;
	cancelLift: () => void;
	openSettings: () => void;
	/** Escape or Cancel on settings: drops the draft, records nothing. */
	closeSettings: () => void;
	bind: (control: string, element: Element) => () => void;
	observe: (
		carrier: CarrierId,
		element: Element,
		options?: { code?: boolean }
	) => () => void;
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
	const surface: SessionSurface = {
		actions(source) {
			const { rendered } = store;
			switch (source) {
				case 'persistent':
					return rendered.persistent.actions;
				case 'banner':
					return rendered.banner?.actions ?? rendered.actions;
				case 'widget':
					return rendered.actions.as('widget');
				default:
					return rendered.actions;
			}
		},
		bind: (control, element) => controller.bind(control, element),
		cancelLift: () => controller.cancelLift(),
		closeSettings: () => controller.closeSettings(host),
		confirmLift: () => {
			void controller.confirmLift();
		},
		has(target) {
			void store.state;
			return store.session.has(target);
		},
		host,
		observe: (carrier, element, options) =>
			controller.observe(carrier, element, options),
		openSettings: host.openSettings,
		get parts() {
			return store.parts;
		},
		get session() {
			return store.session;
		},
		get state() {
			return store.state;
		},
		store,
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
	/** The carrier shows text code put in place of the pack's: it delivers nothing. */
	code?: boolean | undefined;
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
			: surface.observe(params.carrier, node, { code: params.code === true }),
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
				next?.carrier === current?.carrier &&
				next?.code === current?.code
			) {
				return;
			}
			release();
			current = next;
			release = attachControl(node, current);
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

/**
 * Reports, once per prop, host text or layout a component was given under a
 * contract-2 session: the pack supplies every word and the project config
 * the container, so the prop is ignored. A warning in development only.
 */
export const ignoreHostProp = function ignoreHostProp(
	component: string,
	prop: string,
	kind: 'text' | 'layout'
): void {
	const key = `host:${component}.${prop}`;
	if (
		warned.has(key) ||
		(typeof process !== 'undefined' && process.env?.NODE_ENV === 'production')
	) {
		return;
	}
	warned.add(key);
	console.warn(
		kind === 'text'
			? `[inth] ${component}'s \`${prop}\` is ignored under a contract-2 session: every word comes from the policy pack. Change it with the project's wording instead.`
			: `[inth] ${component}'s \`${prop}\` is ignored under a contract-2 session: the container and edge style come from the project config.`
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
