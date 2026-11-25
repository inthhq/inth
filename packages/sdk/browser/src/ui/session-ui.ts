// Promise chains, not async functions, as in `./prompt/prompt.ts`.
/* oxlint-disable promise/prefer-await-to-then, promise/prefer-await-to-callbacks, promise/prefer-catch */
/**
 * The contract-2 stock UI (impl/sdk.md §4.2) on the Privacy Choices
 * surfaces: the banner in the container the session's layout resolves
 * (Card, Banner or Drawer) with its choices in place on Customize, the
 * "Your Privacy Choices" dialog, and the links required on every page.
 *
 * The container's class names and stylesheets load with its prompt module
 * (`./parts/load.ts`), and the dialog's with the dialog: on a script tag,
 * from `inth.choices.js` and its chunk `inth.choices-dialog.js`, which
 * `inth.session.js` loads as `inth.hosted.js` does, so neither carries
 * any contract-2 code.
 *
 * @packageDocumentation
 */

import type { ConsentContainer, ResolvedConsentLayout } from '@inth/sdk-core';
import {
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
} from '@inth/sdk-ui/primitives/surface';
import type { ScrollFades } from '@inth/sdk-ui/primitives/surface';
import { generateThemeCSS } from '@inth/sdk-ui/theme';
import type { Theme } from '@inth/sdk-ui/theme';
import { tabbableElements } from '@inth/sdk-ui/utils';
import { CONTROL_ATTRIBUTE } from '@inth/sdk-ui/utils/envelope-binding';
import { createSurfaceController } from '@inth/sdk-ui/utils/envelope-controller';
import type {
	ControllerSession,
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

import type { ConsentBannerOptions } from '../consent-client.model';
import { dropRejection } from '../drop-rejection';
import { stylesheet } from '../generated/styles';
import { classes as surfaceStyles } from '../generated/ui/surface';
import { createStyle, createUIRoot } from './create-ui-root';
import type { PartSheet } from './dialog/options-sheets';
import { cx, el } from './parts/el';
import type { PartRef } from './parts/el';
import { activeElementOf, focusFirstIn } from './parts/focus-first-in';
import { importDialog, importPanel, importPresentation } from './parts/load';
import { patch } from './parts/morph';
import { watchPhoneLayout } from './parts/watch-phone-layout';
import { buildSessionDialog } from './session/session-dialog';
import {
	CARRIER_ATTRIBUTE,
	carrying,
	langOf,
	linkButton,
	rightEntry,
	SURFACE_ATTRIBUTE,
} from './session/session-parts';
import type { ClassMap, SessionEnv } from './session/session-parts';
import { buildSessionBanner } from './session/session-prompt';

/** The session members the stock surfaces use. */
export type SurfaceSession = ControllerSession;

/**
 * The banner's options. Its container and edge style are the site's, from
 * the project config the envelope carries; only `blockUntilChoice` is the
 * page's.
 */
export type SessionBannerOptions = Pick<
	ConsentBannerOptions,
	'blockUntilChoice'
> & {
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
	/** Add the stock stylesheet. Defaults to `true`; class names stay either way. */
	styles?: boolean;
	noStyle?: boolean;
	nonce?: string;
	/**
	 * The banner, or whether it blocks the page (`blockUntilChoice`).
	 * `false` leaves it to the page; the required links (§4.2) still
	 * render. Its container is the site's, from the envelope.
	 */
	banner?: boolean | SessionBannerOptions;
	/**
	 * @deprecated Ignored. Every word comes from the policy pack; the
	 * site's own text goes in the project config's wording.
	 */
	text?: Readonly<Record<string, string>>;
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
				 * delivers nothing.
				 */
				onOpenSettings: () => void;
		  }
	);

export interface SessionUIHandle {
	host: HTMLElement;
	controller: SurfaceController;
	/** Opens the "Your Privacy Choices" dialog. */
	openSettings: () => void;
	destroy: () => void;
}

/** What a loaded part brings: its class names and stylesheets. */
interface LoadedPart {
	presentation: { classes: ClassMap; sheets: readonly PartSheet[] };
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

/** Where focus goes when the dialog's opener is gone (FOC-03). */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]:not([hidden])',
	'[data-testid="consent-dialog-trigger"]',
	`[${CONTROL_ATTRIBUTE}="links:settings"]`,
];

/** The focused element, inside any shadow root on the way. */
const deepActiveElement = function deepActiveElement(): Element | null {
	let active = document.activeElement;
	while (active?.shadowRoot?.activeElement) {
		active = active.shadowRoot.activeElement;
	}
	return active;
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

const reportLoadError = (what: string) => (error: unknown) => {
	// oxlint-disable-next-line no-console -- A part failed to load.
	console.error(`@inth/sdk: the ${what} failed to load.`, error);
};

/**
 * Renders the stock banner, the Privacy Choices dialog and the required
 * links from a contract-2 session (impl/sdk.md §4.2). The required links
 * (rights, the notice at collection, the signal line and the settings
 * link carrying an objectable notice) mount whatever `banner` and
 * `dialog` say. Contract 1 keeps `mountConsentUI`.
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
			"[inth] A contract-2 session takes every word from the policy pack; the `text` you passed is ignored. Put the site's own wording in the project config."
		);
	}
	const bannerOptions =
		typeof options.banner === 'object' ? options.banner : {};
	if (
		bannerOptions.container !== undefined ||
		bannerOptions.edgeStyle !== undefined
	) {
		warnIgnored(
			'container',
			'[inth] A contract-2 session takes its container and edge style from the project config (the envelope); the `container` and `edgeStyle` you passed are ignored.'
		);
	}
	// Only `blockUntilChoice` is the page's: the envelope lays the banner out.
	const controller = createSurfaceController(session, {
		presentation: { blockUntilChoice: bannerOptions.blockUntilChoice },
		viewportWidth: window.innerWidth,
	});
	const openOwn = ownSettings ? undefined : options.onOpenSettings;
	if (!(ownSettings || openOwn)) {
		console.error(
			'@inth/sdk: mountSessionUI with dialog: false needs onOpenSettings; the settings link delivers nothing without it.'
		);
	}
	const styleText = [
		stylesOn ? `${stylesheet}\n${SESSION_CSS}` : '',
		options.theme ? generateThemeCSS(options.theme) : '',
		options.css ?? '',
	]
		.filter(Boolean)
		.join('\n');
	const ui = createUIRoot(
		resolveContainer(options.container),
		{ colorScheme: options.colorScheme, shadow: options.shadow },
		styleText,
		options.nonce
	);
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
			const style = createStyle(sheet.css, options.nonce);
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

	// What the banner and the dialog load: the container's, the choices'
	// and the dialog's class names and stylesheets.
	const containers = new Map<ConsentContainer['type'], ClassMap>();
	const loading = new Set<string>();
	let choicesClasses: ClassMap | null = null;
	let dialogClasses: ClassMap | null = null;
	let destroyed = false;
	const repaint = { render: (): void => undefined };
	const load = function load(
		key: string,
		start: () => Promise<LoadedPart>,
		keep: (classes: ClassMap) => void,
		what: string
	): void {
		if (loading.has(key)) {
			return;
		}
		loading.add(key);
		start().then(
			(part) => {
				loading.delete(key);
				if (destroyed) {
					return;
				}
				addSheets(part.presentation.sheets);
				keep(part.presentation.classes);
				repaint.render();
			},
			(error: unknown) => {
				// The next render tries again.
				loading.delete(key);
				reportLoadError(what)(error);
			}
		);
	};
	const loadContainer = (type: ConsentContainer['type']) => {
		if (containers.has(type)) {
			return;
		}
		load(
			`container:${type}`,
			() => importPresentation(type),
			(classes) => containers.set(type, classes),
			'consent banner'
		);
	};
	const loadChoices = () => {
		if (choicesClasses) {
			return;
		}
		load(
			'choices',
			importPanel,
			(classes) => {
				choicesClasses = classes;
			},
			'consent options'
		);
	};
	const loadDialog = () => {
		if (dialogClasses) {
			return;
		}
		load(
			'dialog',
			importDialog,
			(classes) => {
				dialogClasses = classes;
			},
			'preference centre'
		);
	};

	let expanded = false;
	/** The slot announced once the banner leaves after a footer action. */
	let committed: 'announce.saved' | 'announce.rejected' | '' | null = null;
	let dialogOpen = false;
	let opener: Element | null = null;
	/** The opener by test id or control: a banner that held it re-renders meanwhile. */
	let openerKey: string | null = null;
	let pendingChoicesFocus = false;
	let pendingCustomizeFocus = false;
	const phoneLayout = watchPhoneLayout(() => repaint.render());

	const bannerShown = (state: SurfaceState) =>
		showBanner && state.banner !== null && state.layout !== null && !dialogOpen;

	/** The dialog's host: the settings link, the rights and `openSettings`. */
	const dialogHost: SurfaceHost = {
		closeSettings() {
			if (!dialogOpen) {
				return;
			}
			dialogOpen = false;
			repaint.render();
		},
		openSettings() {
			if (!ownSettings) {
				openOwn?.();
				return;
			}
			if (dialogOpen) {
				return;
			}
			opener = deepActiveElement();
			openerKey = keyOf(opener);
			// Opening the dialog sends the banner away (PERM-05).
			expanded = false;
			dialogOpen = true;
			controller.settingsOpened();
			loadDialog();
			repaint.render();
		},
	};
	/** The banner's host: Customize opens its choices in place (BNR-14). */
	const bannerHost: SurfaceHost = {
		closeSettings() {
			if (dialogOpen) {
				dialogHost.closeSettings();
				return;
			}
			if (!expanded) {
				return;
			}
			expanded = false;
			pendingCustomizeFocus = true;
			repaint.render();
		},
		openSettings() {
			if (!ownSettings) {
				openOwn?.();
				return;
			}
			if (!bannerShown(controller.getState())) {
				dialogHost.openSettings();
				return;
			}
			if (expanded) {
				return;
			}
			expanded = true;
			pendingChoicesFocus = true;
			controller.settingsOpened();
			loadChoices();
			repaint.render();
		},
	};
	const now = () => controller.getState();
	const envOf = (state: SurfaceState): SessionEnv => ({
		controller,
		noStyle,
		now,
		state,
		theme: options.theme,
	});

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
			out.push(
				rightEntry(env, {
					className: surfaceStyles.rightLink,
					control: right,
					exercised: (right.exercised?.length ?? 0) > 0,
					onClick: () =>
						now().persistent.actions.pressRight(right.id, dialogHost),
					testId: `consent-control-${right.id}`,
					text: text.label(right),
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
		scroll: { current: null } as PartRef,
		shell: { current: null } as PartRef,
	};
	const dialogRefs = {
		body: { current: null } as PartRef,
		card: { current: null } as PartRef,
		title: { current: null } as PartRef,
	};
	const ids = { panel: 'inth-sess-b-panel', title: 'inth-sess-b-title' };

	const renderBanner = function renderBanner(state: SurfaceState): boolean {
		const layout = layoutOf(state);
		const shown = state.banner;
		if (!(bannerShown(state) && layout && shown)) {
			return false;
		}
		const styles = containers.get(layout.type);
		if (!styles) {
			loadContainer(layout.type);
			return false;
		}
		const open = expanded || layout.flow === 'all-in-one';
		if (open) {
			loadChoices();
		}
		const mounted = bannerEl?.isConnected === true;
		bannerEl = patch(
			bannerEl,
			buildSessionBanner({
				env: envOf(state),
				expanded: expanded && layout.flow !== 'all-in-one',
				host: bannerHost,
				ids,
				layout,
				onCommit: (action) => {
					committed = COMMIT_ANNOUNCEMENT[action] ?? committed;
				},
				options: choicesClasses,
				refs: bannerRefs,
				shown,
				// Customize opened the choices in place: say so (`announce.expanded`).
				status: expanded ? state.slots['announce.expanded'] : '',
				styles,
			}),
			bannerScope
		);
		if (!mounted) {
			bannerScope.insertBefore(bannerEl, linksRegion);
		}
		return true;
	};

	const renderDialog = function renderDialog(state: SurfaceState): boolean {
		if (!(ownSettings && dialogOpen && state.envelope)) {
			return false;
		}
		if (!dialogClasses) {
			loadDialog();
			return false;
		}
		dialogEl = patch(
			dialogEl,
			buildSessionDialog({
				env: envOf(state),
				host: dialogHost,
				idPrefix: 'inth-sess-d',
				phone: phoneLayout.matches(),
				refs: dialogRefs,
				styles: dialogClasses,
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
	let bannerFades: ScrollFades | undefined;
	let fadedBanner: HTMLElement | null = null;
	let dialogFades: ScrollFades | undefined;
	let fadedDialog: HTMLElement | null = null;

	const releaseDialogTrap = () => {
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

	// oxlint-disable-next-line complexity -- The banner's and the dialog's effects, in their order.
	const effects = function effects(
		state: SurfaceState,
		banner: boolean,
		dialog: boolean
	): void {
		// Blocking (BNR-13): the page is inert and focus stays in the banner
		// and the required links.
		const blocking = banner && state.blocking && layoutOf(state)?.blocking;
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
		// Scroll-edge fades (LAY-08) on the choices and the dialog body.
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
	};

	let rendering = false;
	let renderAgain = false;
	const render = function render(): void {
		if (destroyed) {
			return;
		}
		if (rendering) {
			renderAgain = true;
			return;
		}
		rendering = true;
		try {
			const state = controller.getState();
			linksEl = patch(linksEl, renderLinks(state), linksRegion);
			const banner = renderBanner(state);
			if (!banner && bannerEl) {
				releaseBannerBlock?.();
				releaseBannerBlock = undefined;
				bannerEl.remove();
				bannerEl = null;
			}
			if (!(banner || state.banner)) {
				// The banner closed: nothing is left to expand.
				expanded = false;
			}
			if (!state.banner && committed !== null) {
				// The choice closed the banner: say how, unless the dialog took over.
				const slot = committed;
				committed = null;
				if (slot && !dialogOpen) {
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
		} finally {
			rendering = false;
		}
		if (renderAgain) {
			renderAgain = false;
			render();
		}
	};

	// Escape folds the choices or closes the dialog and records nothing; it
	// never dismisses a banner (PERM-03).
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || event.defaultPrevented) {
			return;
		}
		if (dialogOpen) {
			event.preventDefault();
			controller.closeSettings(dialogHost);
		} else if (expanded) {
			event.preventDefault();
			controller.closeSettings(bannerHost);
		}
	};
	document.addEventListener('keydown', onKeyDown);
	repaint.render = render;
	const unsubscribe = controller.subscribe(render);
	render();

	return {
		controller,
		destroy() {
			destroyed = true;
			document.removeEventListener('keydown', onKeyDown);
			unsubscribe();
			phoneLayout.stop();
			pageRegion();
			releaseBannerBlock?.();
			releaseBannerBlock = undefined;
			releaseDialogTrap();
			bannerFades?.();
			dialogFades?.();
			for (const entry of bindings.values()) {
				entry.stop();
			}
			bindings.clear();
			controller.dispose();
			ui.releaseScheme();
			ui.host.remove();
		},
		host: ui.host,
		openSettings: () => dialogHost.openSettings(),
	};
};
