// Promise chains, not async functions, as in `./prompt/prompt.ts`.
/* oxlint-disable promise/prefer-await-to-then, promise/prefer-await-to-callbacks, promise/prefer-catch */
/**
 * The stock UI on the Privacy Choices surfaces: the single banner in the
 * container the session's layout resolves (Card, Banner, Pill or Drawer) —
 * handling both the initial prompt (with choices in place on Customize) and
 * reopened settings (`data-reopened="true"`, expanded settings view, close ×,
 * `dialog.title`/`dialog.intro`/`dialog.done`) — plus the links required on
 * every page.
 *
 * On a script tag, `inth.session.js` bundles the session UI and is loaded on
 * demand by `inth.hosted.js` (or `inth.iab.js`) when a surface needs to render.
 *
 * @packageDocumentation
 */

import type {
	ConsentContainer,
	LegalLinks,
	ResolvedConsentLayout,
} from '@inth/sdk-core';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import {
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
} from '@inth/sdk-ui/primitives/surface';
import type { ScrollFades } from '@inth/sdk-ui/primitives/surface';
import * as linksSheet from '@inth/sdk-ui/styles/sheets/links';
import {
	generatePolicyAppearanceCSS,
	generateThemeCSS,
	mergePolicyAppearanceTheme,
	withDefaultTokenFallbacks,
} from '@inth/sdk-ui/theme';
import type { PolicyAppearance, Theme } from '@inth/sdk-ui/theme';
import { tabbableElements } from '@inth/sdk-ui/utils';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import {
	createSurfaceController,
	warnIgnoredPresentation,
} from '@inth/sdk-ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceBanner,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk-ui/utils/envelope-controller';
import {
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
	SESSION_CSS,
} from '@inth/sdk-ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceAction,
} from '@inth/sdk-ui/utils/envelope-surface';
import { isLateEntry } from '@inth/sdk-ui/utils/late-entry';
import { RETURN_TARGETS } from '@inth/sdk-ui/utils/surface-parts';

import type { ConsentBannerOptions } from '../consent-client.model';
import { dropRejection } from '../drop-rejection';
import { stylesheet } from '../generated/styles';
import { classes as surfaceStyles } from '../generated/ui/surface';
import { createSlotApplier } from './create-slot-applier';
import {
	appendStylesheetLinks,
	createStyle,
	createUIRoot,
} from './create-ui-root';
import type { PartSheet } from './dialog/options-sheets';
import { cx, el } from './parts/el';
import type { PartRef } from './parts/el';
import { activeElementOf, focusFirstIn } from './parts/focus-first-in';
import { importPanel, importPresentation } from './parts/load';
import { patch } from './parts/morph';
import type { ViewEnv } from './parts/view-env.model';
import { watchPhoneLayout } from './parts/watch-phone-layout';
import {
	CARRIER_ATTRIBUTE,
	carrying,
	createSessionViews,
	langOf,
	linkButton,
	rightEntry,
	SURFACE_ATTRIBUTE,
} from './session/session-parts';
import type {
	ClassMap,
	SessionEnv,
	SessionPanelModule,
} from './session/session-parts';
import { buildSessionBanner } from './session/session-prompt';
import { mergeSessionTheme } from './session/session-theme';

/** The session members the stock surfaces use. */
export type SurfaceSession = ControllerSession;

/**
 * The banner's options. Its container, edge style and page blocking are the
 * site's, from the policy the envelope carries.
 */
export type SessionBannerOptions = Pick<ConsentBannerOptions, 'legalLinks'> & {
	/**
	 * @deprecated Ignored: set page blocking with the policy's scroll lock,
	 * per region or as the site default.
	 */
	blockUntilChoice?: ConsentBannerOptions['blockUntilChoice'];
	/** @deprecated Ignored: the envelope carries the site's container. */
	container?: ConsentBannerOptions['container'];
	/** @deprecated Ignored: the envelope carries the site's edge style. */
	edgeStyle?: ConsentBannerOptions['edgeStyle'];
};

interface SessionUIBaseOptions {
	/** Where the UI host goes. Defaults to `document.body`. */
	container?: string | HTMLElement;
	/** Render inside a shadow root. Defaults to `true`. */
	shadow?: boolean;
	colorScheme?: 'light' | 'dark' | 'system' | null;
	theme?: Theme;
	/** Extra CSS for the UI root. */
	css?: string;
	/** Stylesheet URLs linked into the UI root after the stock stylesheet. */
	stylesheetUrls?: string[];
	/** Add the stock stylesheet. Defaults to `true`; class names stay either way. */
	styles?: boolean;
	noStyle?: boolean;
	nonce?: string;
	/**
	 * The banner. `false` leaves the first layer to the page; reopened settings
	 * and required links (§4.2) still render. Its container, edge style and
	 * blocking come from the policy.
	 */
	banner?: boolean | SessionBannerOptions;
	/**
	 * @deprecated Ignored. Every word comes from the resolved policy; the
	 * site's own text goes in the project config's wording.
	 */
	text?: Readonly<Record<string, string>>;
	/**
	 * The site's legal links' URLs, when `/init` sends none. Their labels
	 * come from the resolved policy (`link.*`). The banner shows the Privacy
	 * and Cookie Policy in its description (`banner.legalLinks` picks).
	 */
	legalLinks?: LegalLinks;
	/** Called whenever the active rendered surface changes (`'none' | 'banner' | 'dialog'`). */
	onActiveUIChange?: (ui: 'none' | 'banner' | 'dialog') => void;
	/** Called when settings are opened, before the options chunk finishes loading. @internal */
	onSettingsOpen?: () => void;
	/**
	 * When true, suppresses the ordinary session banner while keeping
	 * required links active (used when an IAB surface owns the first layer).
	 *
	 * @internal
	 */
	suppressBanner?: () => boolean;
}

export type SessionUIOptions = SessionUIBaseOptions &
	(
		| {
				/** Reopenable Privacy Choices settings on the banner. Defaults to `true`. */
				dialog?: true;
				onOpenSettings?: never;
		  }
		| {
				/** `false` leaves settings to the page; the required links still render. */
				dialog: false;
				/**
				 * Opens the page's own settings, which must render every
				 * objection switch (§4.6). The settings link and the banner's
				 * settings button call it; without it the settings link
				 * delivers nothing and attempting to open preferences warns once.
				 */
				onOpenSettings?: () => void;
		  }
	);

export interface SessionUIHandle {
	host: HTMLElement;
	controller: SurfaceController;
	/** Current active surface rendered by this UI (`'none' | 'banner' | 'dialog'`). */
	getActiveUI: () => 'none' | 'banner' | 'dialog';
	/** Opens Privacy Choices settings on the banner (`data-reopened="true"`). */
	openSettings: () => void;
	/** Closes reopened settings and drops any unsaved draft. */
	closeSettings: () => void;
	/** Closes both reopened settings and any open banner immediately. */
	closeSurfaces: () => void;
	/** Reopens the banner when the envelope owes a first layer; returns whether it opened. */
	showBanner: () => boolean;
	destroy: () => void;
}

/** What a loaded part brings: its class names and stylesheets. */
interface LoadedPart {
	presentation: { classes: ClassMap; sheets: readonly PartSheet[] };
}

/** The banner as one render shows it: the state, its banner, whether expanded/reopened. */
interface ShownBanner {
	state: SurfaceState;
	banner: SurfaceBanner | null;
	expanded: boolean;
	reopened: boolean;
}

/** A choice in flight: the prompt shows `shown` until core answers. */
interface Hold {
	shown: ShownBanner;
	/** The button that made it, which takes focus back if core refuses. */
	pressed: Element | null;
	timer: ReturnType<typeof setTimeout>;
}

const resolveContainer = (container: SessionUIOptions['container']) => {
	if (typeof container === 'string') {
		const found = document.querySelector<HTMLElement>(container);
		if (!found) {
			throw new Error(
				`@inth/sdk: UI container ${JSON.stringify(container)} not found.`
			);
		}
		return found;
	}
	return container ?? document.body;
};

/** A selector for `element` by its test id or control, or `null`. */
const keyOf = function keyOf(element: Element | null): string | null {
	const quoted = (value: string) => value.replaceAll(/["\\]/gu, '\\$&');
	const testId = element?.getAttribute('data-testid');
	if (testId) {
		return `[data-testid="${quoted(testId)}"]`;
	}
	const control = element?.getAttribute(CONTROL_ATTRIBUTE);
	return control ? `[${CONTROL_ATTRIBUTE}="${quoted(control)}"]` : null;
};

/** Each ignored host option is reported once per page. */
const warnedOptions = new Set<string>();
const warnIgnored = function warnIgnored(key: string, message: string): void {
	if (warnedOptions.has(key)) {
		return;
	}
	warnedOptions.add(key);
	console.warn(message);
};

/** What the page region says once the banner left after `action`. */
const COMMIT_ANNOUNCEMENT: Partial<
	Record<SurfaceAction, 'announce.saved' | 'announce.rejected' | ''>
> = {
	accept: 'announce.saved',
	dismiss: '',
	reject: 'announce.rejected',
	save: 'announce.saved',
};

/**
 * A part that failed to load is asked for again on a render only after this
 * long, doubling up to {@link PART_RETRY_MAX_MS}, so a broken chunk is not
 * requested on every render. The same first wait the UI file's retries use
 * (`UI_LOAD_RETRY_MS`). An explicit open or `showBanner()` asks at once.
 */
const PART_RETRY_MS = 1000;
/** The longest wait between two loads of a failed part, as init retries cap theirs. */
const PART_RETRY_MAX_MS = 30_000;

/**
 * Where the banner is.
 *
 * - `hidden`: not drawn.
 * - `shown`: drawn (either as the first-layer prompt or reopened settings).
 *   A choice in flight (`hold`) freezes what it shows.
 *
 * The banner has no exit animation: it goes as soon as it is answered.
 */
const bannerMachine = createFSM<
	Record<string, never>,
	{ type: 'show' } | { type: 'hide' },
	Record<'hidden' | 'shown', unknown>
>({
	initial: 'hidden',
	states: {
		hidden: { on: { show: { target: 'shown' } } },
		shown: { on: { hide: { target: 'hidden' } } },
	},
});

/**
 * Reopened Privacy Choices settings on the banner.
 *
 * - `closed`: not reopened; the first-layer banner shows if owed.
 * - `loading`: settings were requested, waiting for container and options parts.
 *   A failed load returns to `closed`, keeping the first-layer banner intact.
 * - `open`: the banner shows in expanded settings mode (`data-reopened="true"`).
 */
const settingsMachine = createFSM<
	Record<string, never>,
	| { type: 'open'; loaded: boolean }
	| { type: 'loaded' }
	| { type: 'loadFailed' }
	| { type: 'close' },
	Record<'closed' | 'loading' | 'open', unknown>
>({
	initial: 'closed',
	states: {
		closed: {
			on: {
				open: ({ event }) => ({ target: event.loaded ? 'open' : 'loading' }),
			},
		},
		loading: {
			on: {
				close: { target: 'closed' },
				loadFailed: { target: 'closed' },
				loaded: { target: 'open' },
			},
		},
		open: {
			on: {
				close: { target: 'closed' },
			},
		},
	},
});

/** Customize waits this long for the folded options before it opens them anyway. */
const OPEN_WAIT_MS = 200;
/** A choice core has not answered after this long lets the prompt go. */
const CHOICE_LIMIT_MS = 5000;
/** The banner's legal links unless the page picks: both, in the description. */
const CARD_LINKS: (keyof LegalLinks)[] = ['privacyPolicy', 'cookiePolicy'];
/** Where focus goes after a choice ends the banner (BNR-06). */
const AFTER_CHOICE_TARGETS = [
	'[data-testid="privacy-choices-link"]:not([hidden])',
	'[data-testid="consent-dialog-trigger"]',
	`[${CONTROL_ATTRIBUTE}="links:settings"]`,
];

const reportLoadError = (what: string) => (error: unknown) => {
	// oxlint-disable-next-line no-console -- A part failed to load.
	console.error(`@inth/sdk: the ${what} failed to load.`, error);
};

/**
 * Renders the stock banner (for both the initial prompt and reopened
 * settings) and the required links from a policies session. The required
 * links (rights, the notice at collection, the signal line and the settings
 * link carrying an objectable notice) mount whatever `banner` and `dialog`
 * say.
 *
 * @example
 * ```ts
 * const session = createConsentSession({ contract: 2, backendURL });
 * await session.start();
 * mountSessionUI(session);
 * ```
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One renderer over the controller's state.
export const mountSessionUI = function mountSessionUI(
	session: SurfaceSession,
	options: SessionUIOptions = {}
): SessionUIHandle {
	const noStyle = options.noStyle ?? false;
	const stylesOn = !noStyle && options.styles !== false;
	const ownSettings = options.dialog !== false;
	const showBanner = options.banner !== false;
	if (options.text !== undefined) {
		warnIgnored(
			'text',
			"[inth] A policies session takes every word from the resolved policy; the `text` you passed is ignored. Put the site's own wording in the project config."
		);
	}
	const bannerOptions =
		typeof options.banner === 'object' ? options.banner : {};
	warnIgnoredPresentation({
		blockUntilChoice: bannerOptions.blockUntilChoice,
		container: bannerOptions.container,
		edgeStyle: bannerOptions.edgeStyle,
	});
	const legalKeys =
		bannerOptions.legalLinks === undefined
			? CARD_LINKS
			: bannerOptions.legalLinks;
	const controller = createSurfaceController(session, {
		viewportWidth: window.innerWidth,
	});
	const openOwn = ownSettings ? undefined : options.onOpenSettings;
	let warnedNoSettings = false;
	const warnNoSettings = (): void => {
		if (warnedNoSettings) {
			return;
		}
		warnedNoSettings = true;
		// oxlint-disable-next-line no-console -- Authoring-time diagnostic.
		console.warn(
			'@inth/sdk: `dialog: false` has no `onOpenSettings` handler; preferences cannot be opened.'
		);
	};
	const buildStyleText = (
		theme: Theme | undefined,
		appearance: PolicyAppearance | undefined
	) =>
		[
			stylesOn ? `${stylesheet}\n${SESSION_CSS}` : '',
			noStyle
				? ''
				: generatePolicyAppearanceCSS(appearance, options.colorScheme),
			theme ? generateThemeCSS(theme) : '',
			options.css ?? '',
		]
			.filter(Boolean)
			.join('\n');
	const resolveActiveTheme = (
		armTheme: Readonly<Record<string, unknown>> | undefined,
		appearance: PolicyAppearance | undefined
	): Theme | undefined =>
		mergePolicyAppearanceTheme(
			mergeSessionTheme(options.theme, armTheme),
			appearance
		);
	let renderedArmTheme = session.experimentTheme;
	let renderedAppearance = session.view?.policy.appearance;
	let activeTheme = resolveActiveTheme(renderedArmTheme, renderedAppearance);
	const styleText = buildStyleText(activeTheme, renderedAppearance);
	const ui = createUIRoot(
		resolveContainer(options.container),
		{ colorScheme: options.colorScheme, shadow: options.shadow },
		styleText,
		options.nonce,
		(created) => {
			appendStylesheetLinks(created, options.stylesheetUrls, options.nonce);
		}
	);
	let styleEl = ui.style;
	// The parts contract 1 draws with take the page's `theme.slots` here too.
	const viewEnv: ViewEnv = {
		ctx: {
			client: { theme: activeTheme },
			slot: createSlotApplier(activeTheme?.slots),
		},
		noStyle,
	};
	const syncTheme = function syncTheme(): void {
		const nextArmTheme = session.experimentTheme;
		const nextAppearance = session.view?.policy.appearance;
		if (
			nextArmTheme === renderedArmTheme &&
			nextAppearance === renderedAppearance
		) {
			return;
		}
		renderedArmTheme = nextArmTheme;
		renderedAppearance = nextAppearance;
		activeTheme = resolveActiveTheme(renderedArmTheme, renderedAppearance);
		viewEnv.ctx.client.theme = activeTheme;
		viewEnv.ctx.slot = createSlotApplier(activeTheme?.slots);
		const text = buildStyleText(activeTheme, renderedAppearance);
		if (styleEl) {
			styleEl.textContent = text;
		} else if (text) {
			styleEl = createStyle(text, options.nonce);
			ui.root.prepend(styleEl);
		}
	};
	const addedSheets = new Set<string>();
	/** A part's own rules, once each, before the stock sheet's host rules. */
	const addSheets = function addSheets(sheets: readonly PartSheet[]): void {
		if (!stylesOn) {
			return;
		}
		for (const sheet of sheets) {
			if (addedSheets.has(sheet.id)) {
				continue;
			}
			addedSheets.add(sheet.id);
			const style = createStyle(
				withDefaultTokenFallbacks(sheet.css),
				options.nonce
			);
			style.setAttribute('data-inth-styles', sheet.id);
			ui.root.insertBefore(
				style,
				ui.style?.parentNode === ui.root ? ui.style : ui.wrapper
			);
		}
	};

	// The banner and the required links share one scope: a blocking banner
	// leaves the links operable (§4.2), and the links, after the banner at
	// its z-index, stay above its scrim.
	const bannerScope = el('div');
	const linksRegion = el('div');
	// The page's status region outlives the banner, so a choice's outcome
	// is read once the banner left (BNR-06), as React's prompt reads it.
	const pageStatus = el('div', {
		class: surfaceStyles.visuallyHidden,
		'data-testid': 'consent-banner-announcement',
	});
	const pageRegion = attachLiveRegion(pageStatus);
	bannerScope.append(linksRegion, pageStatus);
	ui.themeRoot.append(bannerScope);
	let linksEl: HTMLElement | null = null;
	let bannerEl: HTMLElement | null = null;
	/** Whether the banner on screen showed after the page painted. */
	let bannerLate = false;
	const bindings = new Map<Element, { key: string; stop: () => void }>();

	// What the banner loads: the container's class names and stylesheets,
	// and the choices panel's parts.
	const containers = new Map<ConsentContainer['type'], ClassMap>();
	const loading = new Set<string>();
	let panelModule: SessionPanelModule | null = null;
	let destroyed = false;
	const repaint = { render: (): void => undefined };
	/** When a render may ask again for a part whose load failed. */
	const retryAt = new Map<string, { at: number; wait: number }>();
	/** An explicit open or `showBanner()`: ask again for failed parts now. */
	const retryPartsNow = (): void => {
		for (const backoff of retryAt.values()) {
			backoff.at = 0;
		}
	};
	const load = function load<Part extends LoadedPart>(
		key: string,
		start: () => Promise<Part>,
		keep: (part: Part) => void,
		what: string,
		failed?: () => void
	): void {
		const backoff = retryAt.get(key);
		if (loading.has(key) || (backoff && Date.now() < backoff.at)) {
			return;
		}
		loading.add(key);
		start().then(
			(part) => {
				loading.delete(key);
				retryAt.delete(key);
				if (destroyed) {
					return;
				}
				addSheets(part.presentation.sheets);
				keep(part);
				repaint.render();
			},
			(error: unknown) => {
				// A render after the wait tries again.
				loading.delete(key);
				const wait = backoff
					? Math.min(backoff.wait * 2, PART_RETRY_MAX_MS)
					: PART_RETRY_MS;
				retryAt.set(key, { at: Date.now() + wait, wait });
				reportLoadError(what)(error);
				if (!destroyed) {
					failed?.();
				}
			}
		);
	};
	const bannerPhase = runFSM(bannerMachine);
	const settingsPhase = runFSM(settingsMachine);
	const failSettingsLoad = (): void => {
		if (settingsPhase.matches('loading')) {
			settingsPhase.send({ type: 'loadFailed' });
			repaint.render();
		}
	};
	const loadContainer = (type: ConsentContainer['type']) => {
		if (containers.has(type)) {
			return;
		}
		load(
			`container:${type}`,
			() => importPresentation(type, options.nonce),
			(part) => containers.set(type, part.presentation.classes),
			'consent banner',
			failSettingsLoad
		);
	};
	const loadChoices = () => {
		if (panelModule) {
			return;
		}
		load(
			'choices',
			() => importPanel(options.nonce),
			(part) => {
				panelModule = part;
			},
			'consent options',
			failSettingsLoad
		);
	};
	// Contract 1's parts, one per place, for the mount's lifetime.
	const views = createSessionViews(() => panelModule);

	/** Customize opened the choices in place on the first-layer banner. */
	let expanded = false;
	/** The choices are mounted, folded until `expanded`. */
	let panelWanted = false;
	/** Customize was pressed: the choices open once they are in, folded. */
	let pendingOpen: ReturnType<typeof setTimeout> | null = null;
	/** The banner the last render showed. */
	let lastShown: ShownBanner | null = null;
	let hold: Hold | null = null;
	/** The slot for a choice currently in flight (before core confirms). */
	let inFlightCommitted: 'announce.saved' | 'announce.rejected' | '' | null =
		null;
	/** The slot announced once the banner leaves after a recorded choice. */
	let committed: 'announce.saved' | 'announce.rejected' | '' | null = null;
	/** Focus was inside the banner when an in-flight choice removed it. */
	let pendingChoiceFocusReturn = false;
	/** Focus was inside `bannerEl` when `removeBanner` detached it this render. */
	let bannerRemovedWithFocus = false;
	/** What the banner's status region reads. */
	let bannerStatus = '';
	/** Alternates so the same words are read again. */
	let echo = false;
	let opener: Element | null = null;
	/** The opener by test id or control: a banner that held it re-renders meanwhile. */
	let openerKey: string | null = null;
	let pendingChoicesFocus = false;
	let pendingCustomizeFocus = false;
	let focusFrame = 0;
	let wasReopened = false;
	/** Bumped as a surface closes, so a reveal scheduled before is dropped. */
	let surfaceToken = 0;
	const phoneLayout = watchPhoneLayout(() => repaint.render());

	/** Reopened settings are active (loaded and shown) on the banner. */
	const settingsActive = (): boolean =>
		ownSettings && settingsPhase.matches('open');
	/** Reopened settings are open or loading. */
	const settingsOpen = (): boolean =>
		ownSettings && !settingsPhase.matches('closed');

	const layoutOf = (state: SurfaceState): ResolvedConsentLayout | null => {
		if (!state.layout) {
			return null;
		}
		return phoneLayout.matches() ? state.layout.phone : state.layout.desktop;
	};

	const bannerAllowed = () => showBanner && options.suppressBanner?.() !== true;
	const bannerShown = (state: SurfaceState) =>
		bannerAllowed() &&
		state.banner !== null &&
		state.layout !== null &&
		!settingsActive();
	const reopenedShown = (state: SurfaceState) =>
		settingsActive() && state.envelope !== null && state.layout !== null;

	const cancelPendingOpen = () => {
		if (pendingOpen !== null) {
			clearTimeout(pendingOpen);
			pendingOpen = null;
		}
	};

	/** Settings host: opens/closes reopened settings mode on the single banner. */
	const settingsHost: SurfaceHost = {
		closeSettings() {
			if (!settingsOpen()) {
				return;
			}
			settingsPhase.send({ type: 'close' });
			surfaceToken += 1;
			repaint.render();
		},
		openSettings() {
			if (session.openPreferences) {
				dropRejection(Promise.resolve(session.openPreferences()));
				return;
			}
			if (!ownSettings) {
				if (openOwn) {
					openOwn();
				} else {
					warnNoSettings();
				}
				return;
			}
			if (settingsOpen()) {
				return;
			}
			opener = deepActiveElement(document);
			openerKey = keyOf(opener);
			expanded = false;
			cancelPendingOpen();
			retryPartsNow();
			const state = controller.getState();
			const layout = layoutOf(state);
			const loaded =
				state.envelope !== null &&
				layout !== null &&
				containers.has(layout.type) &&
				panelModule !== null;
			settingsPhase.send({ loaded, type: 'open' });
			if (loaded) {
				pendingChoicesFocus = true;
			}
			options.onSettingsOpen?.();
			controller.settingsOpened();
			repaint.render();
		},
	};
	/** The choices open now, from their folded state. */
	const openChoices = function openChoices(): void {
		cancelPendingOpen();
		if (expanded || !bannerShown(controller.getState())) {
			return;
		}
		expanded = true;
		pendingChoicesFocus = true;
		// Customize opened the choices in place: say so (`announce.expanded`).
		bannerStatus = controller.getState().slots['announce.expanded'];
		repaint.render();
	};
	/** The banner's host: Customize opens its choices in place (BNR-14). */
	const bannerHost: SurfaceHost = {
		closeSettings() {
			if (settingsOpen()) {
				settingsHost.closeSettings();
				return;
			}
			cancelPendingOpen();
			if (!expanded) {
				return;
			}
			expanded = false;
			bannerStatus = '';
			pendingCustomizeFocus = true;
			repaint.render();
		},
		openSettings() {
			if (session.openPreferences) {
				dropRejection(Promise.resolve(session.openPreferences()));
				return;
			}
			if (!ownSettings) {
				if (openOwn) {
					openOwn();
				} else {
					warnNoSettings();
				}
				return;
			}
			const state = controller.getState();
			if (!bannerShown(state)) {
				settingsHost.openSettings();
				return;
			}
			if (expanded || pendingOpen !== null || hold) {
				return;
			}
			controller.settingsOpened();
			retryPartsNow();
			loadChoices();
			panelWanted = true;
			// A collapsed Banner or Pill has no folded options to open from: it
			// expands at once. A Card or Drawer mounts them folded and opens
			// them once their rules are in, so they animate open; a slow load
			// opens anyway, so the press is answered.
			const layout = layoutOf(state);
			if (layout?.type === 'banner' || layout?.type === 'pill') {
				openChoices();
				return;
			}
			pendingOpen = setTimeout(openChoices, OPEN_WAIT_MS);
			repaint.render();
		},
	};
	const now = () => controller.getState();
	const envOf = (state: SurfaceState): SessionEnv => ({
		controller,
		noStyle,
		now,
		session,
		state,
		theme: activeTheme,
		view: viewEnv,
	});

	/** Say `text` in the banner's live status region. */
	const announce = function announce(text: string): void {
		if (!text) {
			return;
		}
		echo = !echo;
		bannerStatus = echo ? text : `${text}\u200B`;
		repaint.render();
	};

	/** The required links, on every page (§4.2). */
	const renderLinks = function renderLinks(state: SurfaceState): HTMLElement {
		const env = envOf(state);
		const { persistent, text } = state;
		const out: HTMLElement[] = [];
		const { settings } = persistent;
		if (settings) {
			const link = linkButton(env, {
				className: surfaceStyles.rightLink,
				control: settings,
				onClick: () => settingsHost.openSettings(),
				testId: `consent-control-${settings.id}`,
				text: text.label(settings),
			});
			// The link delivers its notice only when it reaches the objection switches (§4.6).
			out.push(ownSettings || openOwn ? carrying('settingsLink', link) : link);
		}
		for (const right of persistent.rights) {
			const label = text.persistentLinkLabelOf(right);
			out.push(
				rightEntry(env, {
					className: surfaceStyles.rightLink,
					control: right,
					exercised: (right.exercised?.length ?? 0) > 0,
					label,
					onClick: () =>
						now().persistent.actions.pressRight(right.id, settingsHost),
					testId: `consent-control-${right.id}`,
					text: label?.text ?? '',
				})
			);
		}
		const nac = persistent.noticeAtCollection;
		if (nac) {
			out.push(
				carrying(
					'noticeAtCollection',
					linkButton(env, {
						className: surfaceStyles.rightLink,
						control: nac,
						href: state.noticeHref,
						onClick: () =>
							dropRejection(now().persistent.actions.press(nac.id)),
						testId: `consent-control-${nac.id}`,
						text: text.label(nac),
					})
				)
			);
		}
		const signal = persistent.signalStatus;
		if (signal) {
			out.push(
				el(
					'output',
					{
						[CONTROL_ATTRIBUTE]: signal.id,
						'data-testid': 'consent-control-signal-status',
					},
					el(
						'span',
						langOf(text.labelOf(signal), text.language),
						text.label(signal)
					)
				)
			);
		}
		if (out.length === 0) {
			return el('div');
		}
		addSheets([linksSheet]);
		return el(
			'nav',
			{
				[BANNER_OPEN_ATTRIBUTE]:
					bannerShown(state) || reopenedShown(state) ? true : undefined,
				'aria-label': persistent.label,
				class: cx(noStyle, SESSION_CLASSES.persistentLinks),
				'data-testid': 'consent-persistent-links',
				dir: text.dir,
				lang: text.language,
			},
			...out
		);
	};

	const bannerRefs = {
		card: { current: null } as PartRef,
		expand: { current: null } as PartRef,
		panel: { current: null } as PartRef,
		scroll: { current: null } as PartRef,
		shell: { current: null } as PartRef,
	};
	const ids = {
		panel: 'inth-sess-b-panel',
		prefix: 'inth-sess-b',
		title: 'inth-sess-b-title',
	};

	/** Let go of a held choice; `refused` gives focus back to what made it. */
	const releaseHold = function releaseHold(refused: boolean): void {
		const released = hold;
		if (!released) {
			return;
		}
		hold = null;
		clearTimeout(released.timer);
		repaint.render();
		if (refused && released.pressed instanceof HTMLElement) {
			const target = released.pressed.isConnected
				? released.pressed
				: bannerRefs.card.current;
			target?.focus({ preventScroll: true });
		}
	};

	/**
	 * Freeze the prompt at a press: it shows what it showed until core
	 * answers, takes no input meanwhile, and lets go when core refuses the
	 * choice, or after {@link CHOICE_LIMIT_MS}.
	 */
	const startHold = function startHold(): Hold | null {
		if (!lastShown) {
			return null;
		}
		cancelPendingOpen();
		const started: Hold = {
			pressed: deepActiveElement(document),
			shown: lastShown,
			timer: setTimeout(() => {
				if (hold === started) {
					releaseHold(false);
				}
			}, CHOICE_LIMIT_MS),
		};
		hold = started;
		repaint.render();
		return started;
	};

	const focusAfterChoice = (): void => {
		for (const selector of AFTER_CHOICE_TARGETS) {
			if (focusFirstIn(selector, ui.themeRoot)) {
				break;
			}
		}
	};

	/** A footer action or the Close, through the state the banner rendered. */
	const onAct = function onAct(
		action: SurfaceAction | 'close',
		useSettings: boolean
	): void {
		const shown = hold?.shown ?? lastShown;
		if (!shown || hold) {
			return;
		}
		if (action === 'customize') {
			shown.banner?.actions.act('customize', bannerHost);
			return;
		}
		const started = startHold();
		const pendingSlot =
			action === 'close' ? '' : (COMMIT_ANNOUNCEMENT[action] ?? '');
		inFlightCommitted = pendingSlot;
		let answer: Promise<boolean>;
		if (action === 'close') {
			answer = shown.banner?.actions.closed() ?? Promise.resolve(false);
		} else if (shown.reopened) {
			answer = shown.state.actions.as('dialog').acted(action, settingsHost);
		} else {
			const actions = useSettings
				? shown.state.actions.as('banner')
				: shown.banner?.actions;
			answer = actions
				? actions.acted(action, bannerHost)
				: Promise.resolve(false);
		}
		void answer.then((ok) => {
			if (hold !== started) {
				return;
			}
			inFlightCommitted = null;
			if (ok) {
				// Say how once the banner leaves, never for a refused press.
				committed = pendingSlot;
				if (bannerPhase.matches('hidden')) {
					const currentState = controller.getState();
					const slot = committed;
					committed = null;
					if (slot) {
						pageRegion.announce(currentState.slots[slot]);
					}
					if (pendingChoiceFocusReturn) {
						pendingChoiceFocusReturn = false;
						focusAfterChoice();
					}
					opener = null;
					openerKey = null;
					releaseHold(false);
				} else {
					repaint.render();
				}
			} else {
				pendingChoiceFocusReturn = false;
				releaseHold(true);
			}
		});
	};

	/** The notice's action: the settings link records its press, then the rights open in place. */
	const onNotice = function onNotice(kind: 'right' | 'settings'): void {
		const shown = lastShown;
		if (!shown || hold) {
			return;
		}
		if (kind === 'settings') {
			shown.banner?.actions.act('customize', bannerHost);
		} else {
			bannerHost.openSettings();
		}
	};

	// oxlint-disable-next-line complexity -- Handles both first-layer prompt and reopened settings on one banner.
	const renderBanner = function renderBanner(state: SurfaceState): boolean {
		const live = state.banner;
		const allowed = bannerAllowed();
		const reopened = reopenedShown(state);
		if (
			hold &&
			((reopened && !hold.shown.reopened) ||
				(!reopened && !allowed) ||
				(!hold.shown.reopened &&
					live !== null &&
					hold.shown.banner !== null &&
					live.policy !== hold.shown.banner.policy))
		) {
			// Reopened settings took over, or another policy's banner replaced
			// the one the choice was made on: that is another prompt.
			releaseHold(false);
		}
		const wantsShow =
			reopened ||
			(allowed &&
				live !== null &&
				state.layout !== null &&
				(!settingsOpen() || bannerEl?.isConnected === true));
		if (wantsShow) {
			bannerPhase.send({ type: 'show' });
			if (!hold) {
				const nextLayout = layoutOf(state);
				const allInOne = nextLayout?.flow === 'all-in-one';
				lastShown = {
					banner: live,
					expanded: !allInOne && (expanded || reopened),
					reopened,
					state,
				};
			}
		} else if (bannerPhase.matches('shown')) {
			// The banner has no exit animation: it goes as soon as it is
			// answered. A choice core has answered lets go of its hold now;
			// one still in flight lets go when its answer comes.
			bannerPhase.send({ type: 'hide' });
			if (committed !== null) {
				releaseHold(false);
			}
		}
		const hidden = bannerPhase.matches('hidden');
		const shown = hidden ? null : (hold?.shown ?? lastShown);
		const layout = shown ? layoutOf(shown.state) : null;
		if (!(shown && layout)) {
			lastShown = hidden ? null : lastShown;
			return false;
		}
		const styles = containers.get(layout.type);
		if (!styles) {
			loadContainer(layout.type);
			return false;
		}
		const allInOne = layout.flow === 'all-in-one';
		if (allInOne || shown.reopened) {
			panelWanted = true;
		}
		if (panelWanted) {
			loadChoices();
		}
		const mounted = bannerEl?.isConnected === true;
		if (!mounted) {
			// Decided each time the banner shows, as React's `useLateEntry`.
			bannerLate = isLateEntry();
		}
		bannerEl = patch(
			bannerEl,
			buildSessionBanner({
				announce,
				env: envOf(shown.state),
				expanded: shown.expanded,
				frozen: hold !== null,
				host: shown.reopened ? settingsHost : bannerHost,
				ids,
				lateEntry: bannerLate,
				layout,
				legalKeys,
				legalLinks: options.legalLinks,
				onAct,
				onCloseSettings: () => controller.closeSettings(settingsHost),
				onNotice,
				options: panelModule,
				panelWanted,
				refs: bannerRefs,
				reopened: shown.reopened,
				rerender: () => repaint.render(),
				shown: shown.banner,
				status: bannerStatus,
				styles,
				views,
			}),
			bannerScope
		);
		if (!mounted) {
			bannerScope.insertBefore(bannerEl, linksRegion);
		}
		return true;
	};

	/** Binds and observes what the live tree renders, once per element. */
	const sync = function sync(): void {
		const live = new Map<Element, string>();
		for (const element of ui.themeRoot.querySelectorAll(
			`[${CONTROL_ATTRIBUTE}],[${SURFACE_ATTRIBUTE}],[${CARRIER_ATTRIBUTE}]`
		)) {
			const control = element.hasAttribute(SURFACE_ATTRIBUTE)
				? 'surface'
				: element.getAttribute(CONTROL_ATTRIBUTE);
			live.set(
				element,
				`${control ?? ''}|${element.getAttribute(CARRIER_ATTRIBUTE) ?? ''}`
			);
		}
		for (const [element, entry] of bindings) {
			if (live.get(element) !== entry.key) {
				entry.stop();
				bindings.delete(element);
			}
		}
		for (const [element, key] of live) {
			if (bindings.has(element)) {
				continue;
			}
			const [control, carrier] = key.split('|');
			const stops = [
				control ? controller.bind(control, element) : undefined,
				carrier ? controller.observe(carrier as CarrierId, element) : undefined,
			];
			bindings.set(element, {
				key,
				stop: () => {
					for (const stop of stops) {
						stop?.();
					}
				},
			});
		}
	};

	let releaseBannerBlock: (() => void) | undefined;
	let bannerFades: ScrollFades | undefined;
	let fadedBanner: HTMLElement | null = null;

	const fades = function fades(
		area: HTMLElement | null,
		current: { area: HTMLElement | null; stop: ScrollFades | undefined }
	): { area: HTMLElement | null; stop: ScrollFades | undefined } {
		if (area === current.area) {
			current.stop?.update();
			return current;
		}
		current.stop?.();
		return { area, stop: area ? attachScrollFades(area) : undefined };
	};

	/** Removes the banner at once, and settles a choice that ended it. */
	const removeBanner = function removeBanner(state: SurfaceState): void {
		releaseBannerBlock?.();
		releaseBannerBlock = undefined;
		const focusWasInside = Boolean(
			bannerEl && bannerEl.contains(activeElementOf(bannerEl))
		);
		bannerRemovedWithFocus = focusWasInside;
		bannerEl?.remove();
		bannerEl = null;
		surfaceToken += 1;
		if (!state.banner) {
			// The banner closed: nothing is left to expand.
			expanded = false;
			panelWanted = false;
			bannerStatus = '';
			cancelPendingOpen();
		}
		if (focusWasInside && !settingsActive()) {
			if (committed !== null) {
				focusAfterChoice();
			} else if (inFlightCommitted !== null) {
				pendingChoiceFocusReturn = true;
			}
		}
	};

	const restoreSettingsOpenerFocus = (bannerStillShown: boolean): void => {
		const savedOpener = opener;
		const savedOpenerKey = openerKey;
		opener = null;
		openerKey = null;
		const active = deepActiveElement(document);
		const lost =
			bannerRemovedWithFocus ||
			active === null ||
			active === document.body ||
			Boolean(bannerEl?.contains(active));
		if (!lost || inFlightCommitted !== null || committed !== null) {
			return;
		}
		const target = savedOpener?.isConnected
			? savedOpener
			: savedOpenerKey && ui.themeRoot.querySelector(savedOpenerKey);
		if (target instanceof HTMLElement && target.isConnected) {
			target.focus({ preventScroll: true });
			if (activeElementOf(target) === target) {
				return;
			}
		}
		if (bannerStillShown) {
			bannerRefs.card.current?.focus({ preventScroll: true });
			return;
		}
		for (const selector of RETURN_TARGETS) {
			if (focusFirstIn(selector, ui.themeRoot)) {
				break;
			}
		}
	};

	// oxlint-disable-next-line complexity, max-statements -- The banner's effects, in their order.
	const effects = function effects(banner: boolean): void {
		const token = surfaceToken;
		const isCurrent = () => surfaceToken === token;
		const layout = lastShown ? layoutOf(lastShown.state) : null;
		// Blocking (BNR-13): the page is inert and focus stays in the banner
		// and the required links.
		const blocking =
			banner && bannerPhase.matches('shown') && layout?.blocking === true;
		if (blocking && !releaseBannerBlock && bannerEl) {
			const release = attachPageBlock(bannerScope);
			const untrap = attachTopLayerTrap(bannerScope, {
				initialFocus: bannerRefs.card.current ?? 'first-tabbable',
			});
			releaseBannerBlock = () => {
				untrap();
				release();
			};
		} else if (!blocking && releaseBannerBlock) {
			releaseBannerBlock();
			releaseBannerBlock = undefined;
		}
		// Open from folded: the options rendered folded with their rules in
		// the page; take their folded size, end the transitions their
		// arrival started, then open them so they animate.
		const panel = bannerRefs.panel.current;
		if (
			banner &&
			pendingOpen !== null &&
			panelModule &&
			panel?.isConnected &&
			(bannerRefs.scroll.current?.childElementCount ?? 0) > 0
		) {
			void panel.offsetHeight;
			for (const animation of panel.getAnimations?.({ subtree: true }) ?? []) {
				if (
					typeof CSSTransition !== 'undefined' &&
					animation instanceof CSSTransition
				) {
					animation.finish();
				}
			}
			openChoices();
		}
		// Closed without a choice, reopened settings return focus to their
		// opener (or to the restored banner / Privacy Choices fallback).
		const isReopened =
			banner && bannerEl?.getAttribute('data-reopened') === 'true';
		if (!isReopened && wasReopened) {
			cancelAnimationFrame(focusFrame);
			restoreSettingsOpenerFocus(banner);
		}
		wasReopened = isReopened;
		bannerRemovedWithFocus = false;

		const optionsInteractive =
			lastShown !== null &&
			(lastShown.expanded || layout?.flow === 'all-in-one') &&
			bannerRefs.panel.current?.inert !== true;
		if (
			banner &&
			pendingChoicesFocus &&
			panelModule &&
			optionsInteractive &&
			bannerRefs.scroll.current
		) {
			const [first] = tabbableElements(bannerRefs.scroll.current);
			const target =
				first ??
				(bannerRefs.scroll.current.childElementCount > 0 &&
				bannerRefs.card.current
					? (tabbableElements(bannerRefs.card.current)[0] ??
						bannerRefs.card.current)
					: undefined);
			if (target) {
				pendingChoicesFocus = false;
				cancelAnimationFrame(focusFrame);
				let frames = 0;
				const focusNow = () => {
					if (destroyed || !target.isConnected) {
						return;
					}
					target.focus({ preventScroll: true });
					if (activeElementOf(target) !== target && frames < 20) {
						frames += 1;
						focusFrame = requestAnimationFrame(focusNow);
					}
				};
				focusNow();
			}
		}
		if (banner && pendingCustomizeFocus) {
			pendingCustomizeFocus = false;
			bannerEl
				?.querySelector<HTMLElement>('[data-action="customize"]')
				?.focus({ preventScroll: true });
		}
		// Scroll-edge fades (LAY-08) on the choices scroll area.
		const bannerArea =
			banner && bannerRefs.scroll.current?.childElementCount
				? bannerRefs.scroll.current
				: null;
		({ area: fadedBanner, stop: bannerFades } = fades(bannerArea, {
			area: fadedBanner,
			stop: bannerFades,
		}));
		views.after({
			isCurrent,
			root: ui.themeRoot.getRootNode() as Document | ShadowRoot,
		});
	};

	let rendering = false;
	let renderAgain = false;
	let batching = false;
	let lastActiveUI: 'none' | 'banner' | 'dialog' | null = null;
	const activeUIOf = (state: SurfaceState): 'none' | 'banner' | 'dialog' => {
		if (
			settingsActive() &&
			state.envelope !== null &&
			bannerEl?.isConnected === true &&
			bannerEl.getAttribute('data-reopened') === 'true'
		) {
			return 'dialog';
		}
		if (
			bannerAllowed() &&
			!settingsActive() &&
			bannerPhase.matches('shown') &&
			bannerEl?.isConnected === true
		) {
			return 'banner';
		}
		return 'none';
	};
	const notifyActiveUI = (next: 'none' | 'banner' | 'dialog'): void => {
		if (next !== lastActiveUI) {
			lastActiveUI = next;
			options.onActiveUIChange?.(next);
		}
	};
	const render = function render(): void {
		if (destroyed || batching) {
			return;
		}
		if (rendering) {
			renderAgain = true;
			return;
		}
		rendering = true;
		let renderedUI: 'none' | 'banner' | 'dialog' = 'none';
		try {
			syncTheme();
			const state = controller.getState();
			const liveLayout = layoutOf(state);
			if (settingsPhase.matches('loading') && state.envelope && liveLayout) {
				if (containers.has(liveLayout.type) && panelModule) {
					settingsPhase.send({ type: 'loaded' });
					pendingChoicesFocus = true;
				} else {
					if (!containers.has(liveLayout.type)) {
						loadContainer(liveLayout.type);
					}
					if (!panelModule) {
						loadChoices();
					}
				}
			}
			views.reset();
			linksEl = patch(linksEl, renderLinks(state), linksRegion);
			const banner = renderBanner(state);
			if (!banner && bannerEl) {
				removeBanner(state);
			}
			if (!(banner || state.banner)) {
				expanded = false;
				panelWanted = false;
				cancelPendingOpen();
			}
			if (!banner && committed !== null && !settingsActive()) {
				// The choice closed the banner: say how.
				const slot = committed;
				committed = null;
				if (slot) {
					pageRegion.announce(state.slots[slot]);
				}
			}
			sync();
			effects(banner);
			renderedUI = activeUIOf(state);
		} finally {
			rendering = false;
		}
		if (renderAgain) {
			renderAgain = false;
			render();
			return;
		}
		notifyActiveUI(renderedUI);
	};

	// Escape closes a rights row's open question first; then closes reopened
	// settings or folds expanded in-place choices, and records nothing. It
	// never dismisses a first-layer banner (PERM-03), nor acts while a choice
	// is in flight.
	// oxlint-disable-next-line complexity -- One key, in the order contract 1 hears it.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || event.defaultPrevented || hold) {
			return;
		}
		const state = now();
		const shell = bannerRefs.shell.current;
		const active = activeElementOf(shell);
		const focusInside = Boolean(
			shell?.isConnected && active && shell.contains(active)
		);
		const layout = lastShown ? layoutOf(lastShown.state) : layoutOf(state);
		const blocking = layout?.blocking === true;
		if (settingsOpen()) {
			if (!(blocking || focusInside)) {
				return;
			}
			event.preventDefault();
			if (state.confirm) {
				controller.cancelLift();
			} else {
				controller.closeSettings(settingsHost);
			}
			return;
		}
		if (!bannerPhase.matches('shown')) {
			return;
		}
		if (state.confirm && (blocking || focusInside)) {
			event.preventDefault();
			controller.cancelLift();
		} else if (
			(expanded || pendingOpen !== null) &&
			(blocking || focusInside)
		) {
			event.preventDefault();
			controller.closeSettings(bannerHost);
		}
	};
	document.addEventListener('keydown', onKeyDown);
	repaint.render = render;
	const unsubscribe = controller.subscribe(render);
	render();

	const closeSurfaces = (): void => {
		if (destroyed) {
			return;
		}
		batching = true;
		try {
			// Both close at once (the handle's contract): the page asked for
			// no surface now.
			settingsPhase.send({ type: 'close' });
			bannerPhase.send({ type: 'hide' });
			expanded = false;
			panelWanted = false;
			lastShown = null;
			inFlightCommitted = null;
			committed = null;
			pendingChoiceFocusReturn = false;
			cancelPendingOpen();
			controller.hideBanner();
			releaseHold(false);
			controller.closeSettings(settingsHost);
		} finally {
			batching = false;
		}
		render();
	};
	const showBannerSurface = (): boolean => {
		if (destroyed) {
			return false;
		}
		if (showBanner) {
			batching = true;
			let opened = false;
			try {
				retryPartsNow();
				opened = controller.showBanner();
				if (opened) {
					settingsPhase.send({ type: 'close' });
					bannerPhase.send({ type: 'show' });
				}
			} finally {
				batching = false;
			}
			if (opened) {
				render();
				return true;
			}
		}
		// No first layer is owed (or banner: false): reopen the banner in
		// settings mode so sites' "Manage cookies" links still let the visitor
		// change their choice.
		settingsHost.openSettings();
		return false;
	};

	return {
		closeSettings: () => controller.closeSettings(settingsHost),
		closeSurfaces,
		controller,
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			document.removeEventListener('keydown', onKeyDown);
			unsubscribe();
			phoneLayout.stop();
			pageRegion();
			cancelPendingOpen();
			cancelAnimationFrame(focusFrame);
			if (hold) {
				clearTimeout(hold.timer);
				hold = null;
			}
			settingsPhase.send({ type: 'close' });
			bannerPhase.send({ type: 'hide' });
			releaseBannerBlock?.();
			releaseBannerBlock = undefined;
			bannerFades?.();
			views.dispose();
			for (const entry of bindings.values()) {
				entry.stop();
			}
			bindings.clear();
			controller.dispose();
			ui.releaseScheme();
			ui.host.remove();
			bannerEl = null;
			notifyActiveUI('none');
		},
		getActiveUI: () => (destroyed ? 'none' : activeUIOf(controller.getState())),
		host: ui.host,
		openSettings: () => settingsHost.openSettings(),
		showBanner: showBannerSurface,
	};
};
