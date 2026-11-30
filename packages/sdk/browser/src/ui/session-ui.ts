// Promise chains, not async functions, as in `./prompt/prompt.ts`.
/* oxlint-disable promise/prefer-await-to-then, promise/prefer-await-to-callbacks, promise/prefer-catch */
/**
 * The stock UI on the Privacy Choices surfaces: the banner in the container
 * the session's layout resolves (Card, Banner or Drawer) with its choices in
 * place on Customize, the "Your Privacy Choices" dialog, and the links
 * required on every page. The banner and the dialog are drawn from the
 * envelope (`envelopePanel`): the rights rows, the category group with its
 * vendor tables, the notice's action, the inline legal links and the
 * optional Close.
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
	afterMotion,
	attachBackdropGuard,
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
} from '@inth/sdk-ui/primitives/surface';
import type { LiveRegion, ScrollFades } from '@inth/sdk-ui/primitives/surface';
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
import { importDialog, importPanel, importPresentation } from './parts/load';
import { patch } from './parts/morph';
import { prefersReducedMotionNow } from './parts/prefers-reduced-motion-now';
import type { ViewEnv } from './parts/view-env.model';
import { watchPhoneLayout } from './parts/watch-phone-layout';
import { buildSessionDialog } from './session/session-dialog';
import type {
	SessionDialogModule,
	SessionDialogSheet,
} from './session/session-dialog';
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
	 * The banner. `false` leaves it to the page; the required links (§4.2) still
	 * render. Its container, edge style and blocking come from the policy.
	 */
	banner?: boolean | SessionBannerOptions;
	/**
	 * @deprecated Ignored. Every word comes from the resolved policy; the
	 * site's own text goes in the project config's wording.
	 */
	text?: Readonly<Record<string, string>>;
	/**
	 * The site's legal links' URLs, when `/init` sends none. Their labels
	 * come from the resolved policy (`link.*`). The banner shows the Privacy and Cookie
	 * Policy in its description (`banner.legalLinks` picks), the dialog
	 * its regime's one in its footer.
	 */
	legalLinks?: LegalLinks;
	/** Called whenever the active rendered surface changes (`'none' | 'banner' | 'dialog'`). */
	onActiveUIChange?: (ui: 'none' | 'banner' | 'dialog') => void;
	/** Called when the settings surface is opened, before its dialog chunk finishes loading. @internal */
	onSettingsOpen?: () => void;
	/**
	 * When true, suppresses the ordinary session banner while keeping
	 * required links and dialog active (used when an IAB surface owns the
	 * first layer).
	 *
	 * @internal
	 */
	suppressBanner?: () => boolean;
}

export type SessionUIOptions = SessionUIBaseOptions &
	(
		| {
				/** The Privacy Choices dialog. Defaults to `true`. */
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
	/** Opens the "Your Privacy Choices" dialog. */
	openSettings: () => void;
	/** Closes the "Your Privacy Choices" dialog and drops its draft. */
	closeSettings: () => void;
	/** Closes both the dialog and any open banner immediately. */
	closeSurfaces: () => void;
	/** Reopens the banner when the envelope owes a first layer; returns whether it opened. */
	showBanner: () => boolean;
	destroy: () => void;
}

/** What a loaded part brings: its class names and stylesheets. */
interface LoadedPart {
	presentation: { classes: ClassMap; sheets: readonly PartSheet[] };
}

/** The banner as one render shows it: the state, its banner, whether its options are open. */
interface ShownBanner {
	state: SurfaceState;
	banner: SurfaceBanner;
	expanded: boolean;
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
 * - `shown`: drawn. A choice in flight (`hold`) freezes what it shows.
 * - `leaving`: the exit plays (`stopLeaving`), then `hidden`. Coming back
 *   ends the state and so cancels the exit; the next exit plays in full.
 */
const bannerMachine = createFSM<
	Record<string, never>,
	{ type: 'show' } | { type: 'leave' } | { type: 'hide' },
	Record<'hidden' | 'leaving' | 'shown', unknown>
>({
	initial: 'hidden',
	states: {
		hidden: { on: { show: { target: 'shown' } } },
		leaving: { on: { hide: { target: 'hidden' }, show: { target: 'shown' } } },
		shown: { on: { hide: { target: 'hidden' }, leave: { target: 'leaving' } } },
	},
});

/** Leaving a state with a sheet: no sheet. */
const NO_SHEET = { sheet: null };

/**
 * The Privacy Choices dialog.
 *
 * - `closed`: not open; the banner may show.
 * - `loading`: open, its part still loading. The banner stays away. A
 *   failed load goes back to `closed`, so the banner returns and the next
 *   open loads again.
 * - `open`: drawn, no phone sheet.
 * - `sheet`: drawn, with the phone sheet for `sheet.category` on top.
 * - `sheetClosing`: the sheet animates out for {@link SHEET_EXIT_MS}.
 *
 * `sheetOpener` names the row that opened the last sheet, which takes
 * focus back when it closes.
 */
const dialogMachine = createFSM<
	{ sheet: SessionDialogSheet | null; sheetOpener: string | null },
	| { type: 'open'; loaded: boolean }
	| { type: 'loaded' }
	| { type: 'loadFailed' }
	| { type: 'close' }
	| { type: 'openSheet'; category: string; opener: string }
	| { type: 'closeSheet'; animate: boolean }
	| { type: 'dropSheet' }
	| { type: 'sheetGone' },
	Record<'closed' | 'loading' | 'open' | 'sheet' | 'sheetClosing', unknown>
>({
	context: { sheet: null, sheetOpener: null },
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
				openSheet: ({ event }) => ({
					context: {
						sheet: { category: event.category, closing: false },
						sheetOpener: event.opener,
					},
					target: 'sheet',
				}),
			},
		},
		sheet: {
			on: {
				close: { context: NO_SHEET, target: 'closed' },
				closeSheet: ({ context, event }) =>
					event.animate && context.sheet
						? {
								context: { sheet: { ...context.sheet, closing: true } },
								target: 'sheetClosing',
							}
						: { context: NO_SHEET, target: 'open' },
				dropSheet: { context: NO_SHEET, target: 'open' },
				openSheet: ({ event }) => ({
					context: {
						sheet: { category: event.category, closing: false },
						sheetOpener: event.opener,
					},
					target: 'sheet',
				}),
			},
		},
		sheetClosing: {
			on: {
				close: { context: NO_SHEET, target: 'closed' },
				dropSheet: { context: NO_SHEET, target: 'open' },
				openSheet: ({ event }) => ({
					context: {
						sheet: { category: event.category, closing: false },
						sheetOpener: event.opener,
					},
					target: 'sheet',
				}),
				sheetGone: { context: NO_SHEET, target: 'open' },
			},
		},
	},
});

/** Exits are 160ms; the controllers add their own slack. */
const EXIT_MS = 160;
/** A closing sheet animates out this long, inert (NEST-03). */
const SHEET_EXIT_MS = 160;
/** The "Saved" cue stays this long, on a timer, not an animation (MOT-03). */
const CUE_MS = 1700;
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
 * Renders the stock banner, the Privacy Choices dialog and the required
 * links from a policies session. The required links
 * (rights, the notice at collection, the signal line and the settings
 * link carrying an objectable notice) mount whatever `banner` and
 * `dialog` say.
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
	// its z-index, stay above its scrim. The dialog, after both, covers them.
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
	let dialogEl: HTMLElement | null = null;
	const bindings = new Map<Element, { key: string; stop: () => void }>();

	// What the banner and the dialog load: the container's class names and
	// stylesheets, the options' parts and the dialog's.
	const containers = new Map<ConsentContainer['type'], ClassMap>();
	const loading = new Set<string>();
	let panelModule: SessionPanelModule | null = null;
	let dialogModule: SessionDialogModule | null = null;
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
	const loadContainer = (type: ConsentContainer['type']) => {
		if (containers.has(type)) {
			return;
		}
		load(
			`container:${type}`,
			() => importPresentation(type, options.nonce),
			(part) => containers.set(type, part.presentation.classes),
			'consent banner'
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
			'consent options'
		);
	};
	const loadDialog = () => {
		if (dialogModule) {
			return;
		}
		load(
			'dialog',
			() => importDialog(options.nonce),
			(part) => {
				dialogModule = part;
				// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
				dialogPhase.send({ type: 'loaded' });
			},
			'preference centre',
			() => {
				// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
				dialogPhase.send({ type: 'loadFailed' });
				repaint.render();
			}
		);
	};
	// Contract 1's parts, one per place, for the mount's lifetime.
	const views = createSessionViews(() => panelModule ?? dialogModule);

	/** Customize opened the choices in place. */
	let expanded = false;
	/** The choices are mounted, folded until `expanded`. */
	let panelWanted = false;
	/** Customize was pressed: the choices open once they are in, folded. */
	let pendingOpen: ReturnType<typeof setTimeout> | null = null;
	/** The banner the last render showed, which its exit keeps. */
	let lastShown: ShownBanner | null = null;
	let hold: Hold | null = null;
	let stopLeaving: (() => void) | undefined;
	/** The slot announced once the banner leaves after a recorded choice. */
	let committed: 'announce.saved' | 'announce.rejected' | '' | null = null;
	/** What the banner's status region reads. */
	let bannerStatus = '';
	/** Alternates so the same words are read again. */
	let echo = false;
	let opener: Element | null = null;
	/** The opener by test id or control: a banner that held it re-renders meanwhile. */
	let openerKey: string | null = null;
	let pendingChoicesFocus = false;
	let pendingCustomizeFocus = false;
	let cue = 0;
	let cueCount = 0;
	let lastCue = 0;
	let cueTimer: ReturnType<typeof setTimeout> | undefined;
	/** Bumped as a surface closes, so a reveal scheduled before is dropped. */
	let surfaceToken = 0;
	const phoneLayout = watchPhoneLayout(() => repaint.render());
	const bannerPhase = runFSM(bannerMachine, {
		leaving: (_snapshot, scope) => {
			scope.onExit(() => {
				stopLeaving?.();
				stopLeaving = undefined;
			});
		},
	});
	const dialogPhase = runFSM(dialogMachine, {
		loading: () => loadDialog(),
		sheetClosing: (_snapshot, scope) => {
			scope.setTimeout(() => {
				dialogPhase.send({ type: 'sheetGone' });
				repaint.render();
			}, SHEET_EXIT_MS);
		},
	});
	/** The dialog is open, or loading to open; the banner stays away. */
	const dialogOpen = (): boolean => !dialogPhase.matches('closed');
	/** The phone sheet the dialog shows, if any. */
	const sheetNow = (): SessionDialogSheet | null =>
		dialogPhase.getSnapshot().context.sheet;

	const bannerAllowed = () => showBanner && options.suppressBanner?.() !== true;
	const bannerShown = (state: SurfaceState) =>
		bannerAllowed() &&
		state.banner !== null &&
		state.layout !== null &&
		!dialogOpen();

	const cancelPendingOpen = () => {
		if (pendingOpen !== null) {
			clearTimeout(pendingOpen);
			pendingOpen = null;
		}
	};

	/** The dialog's host: the settings link, the rights and `openSettings`. */
	const dialogHost: SurfaceHost = {
		closeSettings() {
			if (!dialogOpen()) {
				return;
			}
			dialogPhase.send({ type: 'close' });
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
			if (dialogOpen()) {
				return;
			}
			opener = deepActiveElement(document);
			openerKey = keyOf(opener);
			// Opening the dialog sends the banner away (PERM-05).
			expanded = false;
			cancelPendingOpen();
			retryPartsNow();
			dialogPhase.send({ loaded: dialogModule !== null, type: 'open' });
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
			if (dialogOpen()) {
				dialogHost.closeSettings();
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
				dialogHost.openSettings();
				return;
			}
			if (expanded || pendingOpen !== null || hold) {
				return;
			}
			controller.settingsOpened();
			retryPartsNow();
			loadChoices();
			panelWanted = true;
			// A collapsed Banner has no folded options to open from: it
			// expands at once. A Card or Drawer mounts them folded and opens
			// them once their rules are in, so they animate open; a slow load
			// opens anyway, so the press is answered.
			// oxlint-disable-next-line no-use-before-define -- Defined below.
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

	/** Say `text` in the surface the visitor is in: the dialog's top layer, else the banner. */
	let dialogRegions = new Map<HTMLElement, LiveRegion>();
	const announce = function announce(text: string): void {
		if (!text) {
			return;
		}
		if (dialogOpen()) {
			// oxlint-disable-next-line no-use-before-define -- Defined below.
			const status = sheetNow() ? dialogRefs.sheetStatus : dialogRefs.status;
			const region = status.current
				? dialogRegions.get(status.current)
				: undefined;
			region?.announce(text);
			return;
		}
		echo = !echo;
		bannerStatus = echo ? text : `${text}​`;
		repaint.render();
	};

	const showCue = () => {
		cueCount += 1;
		cue = cueCount;
		if (cueTimer !== undefined) {
			clearTimeout(cueTimer);
		}
		cueTimer = setTimeout(() => {
			cueTimer = undefined;
			cue = 0;
			repaint.render();
		}, CUE_MS);
		repaint.render();
	};

	const openSheet = (category: string, openerName: string) => {
		dialogPhase.send({ category, opener: openerName, type: 'openSheet' });
		repaint.render();
	};
	const closeSheet = () => {
		dialogPhase.send({
			animate: !prefersReducedMotionNow() && phoneLayout.matches(),
			type: 'closeSheet',
		});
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
				onClick: () => dialogHost.openSettings(),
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
						now().persistent.actions.pressRight(right.id, dialogHost),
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
				[BANNER_OPEN_ATTRIBUTE]: bannerShown(state) ? true : undefined,
				'aria-label': persistent.label,
				class: cx(noStyle, SESSION_CLASSES.persistentLinks),
				'data-testid': 'consent-persistent-links',
				dir: text.dir,
				lang: text.language,
			},
			...out
		);
	};

	const layoutOf = (state: SurfaceState): ResolvedConsentLayout | null => {
		if (!state.layout) {
			return null;
		}
		return phoneLayout.matches() ? state.layout.phone : state.layout.desktop;
	};

	const bannerRefs = {
		card: { current: null } as PartRef,
		expand: { current: null } as PartRef,
		panel: { current: null } as PartRef,
		scroll: { current: null } as PartRef,
		shell: { current: null } as PartRef,
	};
	const dialogRefs = {
		body: { current: null } as PartRef,
		card: { current: null } as PartRef,
		sheet: { current: null } as PartRef,
		sheetBody: { current: null } as PartRef,
		sheetStatus: { current: null } as PartRef,
		sheetTitle: { current: null } as PartRef,
		status: { current: null } as PartRef,
		title: { current: null } as PartRef,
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
			shown.banner.actions.act('customize', bannerHost);
			return;
		}
		const started = startHold();
		const answer =
			action === 'close'
				? shown.banner.actions.closed()
				: (useSettings
						? shown.state.actions.as('banner')
						: shown.banner.actions
					).acted(action, bannerHost);
		void answer.then((ok) => {
			if (hold !== started) {
				return;
			}
			if (ok) {
				// Say how once the banner leaves, never for a refused press.
				committed =
					action === 'close' ? '' : (COMMIT_ANNOUNCEMENT[action] ?? '');
				repaint.render();
			} else {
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
			shown.banner.actions.act('customize', bannerHost);
		} else {
			bannerHost.openSettings();
		}
	};

	// oxlint-disable-next-line complexity -- The phase follows contract 1's prompt.
	const renderBanner = function renderBanner(state: SurfaceState): boolean {
		const live = state.banner;
		const allowed = bannerAllowed();
		if (
			hold &&
			(!allowed ||
				dialogOpen() ||
				(live !== null && live.policy !== hold.shown.banner.policy))
		) {
			// The dialog took over, or another policy's banner replaced the
			// one the choice was made on: that is another prompt.
			releaseHold(false);
		}
		if (!allowed || dialogOpen()) {
			bannerPhase.send({ type: 'hide' });
		} else if (live && state.layout && !hold) {
			bannerPhase.send({ type: 'show' });
			lastShown = {
				banner: live,
				expanded: expanded && layoutOf(state)?.flow !== 'all-in-one',
				state,
			};
		} else if (!live && bannerPhase.matches('shown')) {
			// Any end but the dialog plays the exit (PERM-05).
			bannerPhase.send({ type: prefersReducedMotionNow() ? 'hide' : 'leave' });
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
		if (allInOne) {
			panelWanted = true;
		}
		if (panelWanted) {
			loadChoices();
		}
		const leaving = bannerPhase.matches('leaving');
		const mounted = bannerEl?.isConnected === true;
		bannerEl = patch(
			bannerEl,
			buildSessionBanner({
				announce,
				env: envOf(shown.state),
				expanded: shown.expanded,
				frozen: hold !== null,
				host: bannerHost,
				ids,
				layout,
				leaving,
				legalKeys,
				legalLinks: options.legalLinks,
				onAct,
				onNotice,
				options: panelModule,
				panelWanted,
				refs: bannerRefs,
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

	const renderDialog = function renderDialog(state: SurfaceState): boolean {
		// While `loading`, the part loads; the dialog draws once it is in.
		if (!(ownSettings && dialogOpen() && state.envelope && dialogModule)) {
			return false;
		}
		const phone = phoneLayout.matches();
		if (!phone && sheetNow()) {
			// Desktop never nests, and a viewport change drops an open sheet
			// (NEST-01, NEST-06).
			dialogPhase.send({ type: 'dropSheet' });
		}
		dialogEl = patch(
			dialogEl,
			buildSessionDialog({
				announce,
				closeSheet,
				cue,
				env: envOf(state),
				host: dialogHost,
				idPrefix: 'inth-sess-d',
				legalLinks: options.legalLinks,
				module: dialogModule,
				onRecorded: showCue,
				openSheet,
				phone,
				refs: dialogRefs,
				rerender: () => repaint.render(),
				sheet: sheetNow(),
				views,
			}),
			ui.themeRoot
		);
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
	let releaseDialog: (() => void) | undefined;
	let releaseSheet: (() => void) | undefined;
	let trappedSheet: HTMLElement | null = null;
	let releaseGuard: (() => void) | undefined;
	let bannerFades: ScrollFades | undefined;
	let fadedBanner: HTMLElement | null = null;
	let dialogFades: ScrollFades | undefined;
	let fadedDialog: HTMLElement | null = null;
	let sheetFades: ScrollFades | undefined;
	let fadedSheet: HTMLElement | null = null;

	const releaseDialogTrap = () => {
		releaseSheet?.();
		releaseSheet = undefined;
		trappedSheet = null;
		releaseGuard?.();
		releaseGuard = undefined;
		for (const region of dialogRegions.values()) {
			region();
		}
		dialogRegions = new Map();
		const release = releaseDialog;
		releaseDialog = undefined;
		release?.();
	};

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
		stopLeaving?.();
		stopLeaving = undefined;
		releaseBannerBlock?.();
		releaseBannerBlock = undefined;
		const focusWasInside = Boolean(
			bannerEl && bannerEl.contains(activeElementOf(bannerEl))
		);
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
		if (focusWasInside && !dialogOpen() && committed !== null) {
			for (const selector of AFTER_CHOICE_TARGETS) {
				if (focusFirstIn(selector, ui.themeRoot)) {
					break;
				}
			}
		}
	};

	// oxlint-disable-next-line complexity, max-statements -- The banner's and the dialog's effects, in their order.
	const effects = function effects(
		state: SurfaceState,
		banner: boolean,
		dialog: boolean
	): void {
		const token = surfaceToken;
		const isCurrent = () => surfaceToken === token;
		const layout = lastShown ? layoutOf(lastShown.state) : null;
		// The exit plays, then the banner leaves.
		if (banner && bannerPhase.matches('leaving') && !stopLeaving && bannerEl) {
			const leaving = bannerEl;
			stopLeaving = afterMotion(
				leaving.querySelector('*') ?? leaving,
				() => {
					stopLeaving = undefined;
					if (bannerPhase.matches('leaving') && bannerEl === leaving) {
						bannerPhase.send({ type: 'hide' });
						lastShown = null;
						releaseHold(false);
						repaint.render();
					}
				},
				{ duration: EXIT_MS, reducedMotion: prefersReducedMotionNow() }
			);
		}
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
		// Open, the dialog blocks the page, takes focus on its title and holds
		// it, and gives it back to its opener on close (FOC-01..03).
		if (dialog && !releaseDialog && dialogEl && dialogRefs.card.current) {
			const release = attachPageBlock(dialogEl);
			const untrap = attachTopLayerTrap(dialogRefs.card.current, {
				initialFocus: dialogRefs.title.current,
				returnFocus: () => {
					const target = opener?.isConnected
						? opener
						: openerKey && ui.themeRoot.querySelector(openerKey);
					opener = null;
					openerKey = null;
					if (target instanceof HTMLElement && target.isConnected) {
						target.focus({ preventScroll: true });
						if (activeElementOf(target) === target) {
							return target;
						}
					}
					for (const selector of RETURN_TARGETS) {
						const fallback = focusFirstIn(selector, ui.themeRoot);
						if (fallback) {
							return fallback;
						}
					}
					return null;
				},
			});
			releaseDialog = () => {
				// Release the page first: focus can't return to an inert opener.
				release();
				untrap();
			};
		}
		// A sheet is the top layer while it shows: it holds focus, and
		// closing it returns focus to the row that opened it (NEST-04).
		const sheet = sheetNow();
		const sheetElement =
			dialog && sheet && !sheet.closing ? dialogRefs.sheet.current : null;
		if (sheetElement !== trappedSheet) {
			releaseSheet?.();
			releaseSheet = undefined;
			trappedSheet = sheetElement;
			if (sheetElement) {
				const openerName = dialogPhase.getSnapshot().context.sheetOpener ?? '';
				releaseSheet = attachTopLayerTrap(sheetElement, {
					initialFocus: dialogRefs.sheetTitle.current,
					returnFocus: () =>
						dialogRefs.card.current?.querySelector<HTMLElement>(
							`[data-opener="${openerName}"]`
						) ?? dialogRefs.title.current,
				});
			}
		}
		// A tap on the dimmed parent closes only the sheet, and the tap's
		// click never lands on what is under it (NEST-04, NEST-05).
		if (dialog && dialogEl && !releaseGuard) {
			releaseGuard = attachBackdropGuard(dialogEl, {
				isBackdrop: (target) =>
					sheetNow()?.closing === false &&
					!(dialogRefs.sheet.current?.contains(target) ?? false),
				onBackdrop: () => closeSheet(),
			});
		}
		// Each dialog layer's own status region (SR-01).
		if (dialog) {
			const wanted = [dialogRefs.status.current, dialogRefs.sheetStatus.current]
				.filter((node): node is HTMLElement => node?.isConnected === true)
				.filter((node) => node !== dialogRefs.sheetStatus.current || sheet);
			for (const [element, region] of dialogRegions) {
				if (!wanted.includes(element)) {
					region();
					dialogRegions.delete(element);
				}
			}
			for (const element of wanted) {
				if (!dialogRegions.has(element)) {
					dialogRegions.set(element, attachLiveRegion(element));
				}
			}
		}
		// Replay the "Saved" cue on every change (SR-07, MOT-03).
		if (dialog && cue > 0 && cue !== lastCue && dialogEl) {
			for (const node of dialogEl.querySelectorAll(
				'[data-testid="consent-dialog-saved-cue"]'
			)) {
				node.replaceWith(node.cloneNode(true));
			}
		}
		lastCue = cue;
		if (banner && pendingChoicesFocus && bannerRefs.scroll.current) {
			const [first] = tabbableElements(bannerRefs.scroll.current);
			if (first) {
				pendingChoicesFocus = false;
				first.focus({ preventScroll: true });
			}
		}
		if (banner && pendingCustomizeFocus) {
			pendingCustomizeFocus = false;
			bannerEl
				?.querySelector<HTMLElement>('[data-action="customize"]')
				?.focus({ preventScroll: true });
		}
		// Scroll-edge fades (LAY-08) on the choices and the dialog bodies.
		const bannerArea =
			banner && bannerRefs.scroll.current?.childElementCount
				? bannerRefs.scroll.current
				: null;
		({ area: fadedBanner, stop: bannerFades } = fades(bannerArea, {
			area: fadedBanner,
			stop: bannerFades,
		}));
		({ area: fadedDialog, stop: dialogFades } = fades(
			dialog ? dialogRefs.body.current : null,
			{ area: fadedDialog, stop: dialogFades }
		));
		({ area: fadedSheet, stop: sheetFades } = fades(
			dialog && sheet ? dialogRefs.sheetBody.current : null,
			{ area: fadedSheet, stop: sheetFades }
		));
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
			ownSettings &&
			dialogOpen() &&
			state.envelope !== null &&
			dialogEl?.isConnected === true
		) {
			return 'dialog';
		}
		if (
			showBanner &&
			!dialogOpen() &&
			bannerPhase.matches('shown', 'leaving') &&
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
			if (!state.banner && committed !== null) {
				// The choice closed the banner: say how, unless the dialog took over.
				const slot = committed;
				committed = null;
				if (slot && !dialogOpen()) {
					pageRegion.announce(state.slots[slot]);
				}
			}
			const dialog = renderDialog(state);
			if (!dialog && dialogEl) {
				dialogEl.remove();
				dialogEl = null;
				releaseDialogTrap();
			}
			sync();
			effects(state, banner, dialog);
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

	// Escape closes a rights row's open question first; then it folds the
	// choices, closes the top sheet or the dialog, and records nothing. It
	// never dismisses a banner (PERM-03), nor acts while a choice is in
	// flight.
	// oxlint-disable-next-line complexity -- One key, in the order contract 1 hears it.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || event.defaultPrevented || hold) {
			return;
		}
		const state = now();
		if (dialogOpen()) {
			event.preventDefault();
			if (sheetNow()?.closing === false) {
				closeSheet();
			} else if (state.confirm) {
				controller.cancelLift();
			} else {
				controller.closeSettings(dialogHost);
			}
			return;
		}
		if (!bannerPhase.matches('shown')) {
			return;
		}
		const shell = bannerRefs.shell.current;
		const active = activeElementOf(shell);
		const focusInside = Boolean(shell && active && shell.contains(active));
		const layout = lastShown ? layoutOf(lastShown.state) : null;
		if (state.confirm && (layout?.blocking === true || focusInside)) {
			event.preventDefault();
			controller.cancelLift();
		} else if (expanded || pendingOpen !== null) {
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
			// Both close at once, without the banner's exit (the handle's
			// contract): the page asked for no surface now.
			dialogPhase.send({ type: 'close' });
			bannerPhase.send({ type: 'hide' });
			lastShown = null;
			controller.hideBanner();
			releaseHold(false);
			controller.closeSettings(dialogHost);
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
					dialogPhase.send({ type: 'close' });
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
		// No first layer is owed (or banner: false): open settings so sites'
		// "Manage cookies" links still let the visitor change their choice.
		dialogHost.openSettings();
		return false;
	};

	return {
		closeSettings: () => controller.closeSettings(dialogHost),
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
			if (hold) {
				clearTimeout(hold.timer);
				hold = null;
			}
			clearTimeout(cueTimer);
			dialogPhase.send({ type: 'close' });
			bannerPhase.send({ type: 'hide' });
			stopLeaving?.();
			releaseBannerBlock?.();
			releaseBannerBlock = undefined;
			releaseDialogTrap();
			bannerFades?.();
			dialogFades?.();
			sheetFades?.();
			views.dispose();
			for (const entry of bindings.values()) {
				entry.stop();
			}
			bindings.clear();
			controller.dispose();
			ui.releaseScheme();
			ui.host.remove();
			bannerEl = null;
			dialogEl = null;
			notifyActiveUI('none');
		},
		getActiveUI: () => (destroyed ? 'none' : activeUIOf(controller.getState())),
		host: ui.host,
		openSettings: () => dialogHost.openSettings(),
		showBanner: showBannerSurface,
	};
};
