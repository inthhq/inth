/**
 * The page's contract-2 surfaces: the shared surface controller
 * (`@inth/sdk/ui/utils/envelope-controller`) turned into the consent
 * prompt's Card, Banner or Drawer (the same markup `prompt.astro` renders,
 * from `../prompt/render-prompt`), the required links, the
 * `<ConsentDialogLink>` triggers bound to `links:settings`, and the
 * `<PrivacyChoicesLink>`s. Every decision is the controller's; this file
 * is its DOM host, as React's prompt surface is under
 * `ConsentSessionProvider`. It renders the controller's state, opens the
 * session's settings in place on Customize, binds controls, hands each
 * notice carrier to `observe`, and routes clicks through the bound action
 * sets of the state they were rendered from.
 *
 * @internal
 */

import { getSurfaceSession, PHONE_LAYOUT_QUERY } from '@inth/sdk/engine';
import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
import { announcementText } from '@inth/sdk/surface-state';
import {
	afterMotion,
	attachLiveRegion,
	attachPageBlock,
	attachTopLayerTrap,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';

import type { AstroConsentSaveInput } from '../astro-consent-client.model';
import {
	SESSION_BANNER_ATTRIBUTE,
	SESSION_CSS_ATTRIBUTE,
	SESSION_PROMPT_SLOT_ATTRIBUTE,
} from '../banner/prompt-slot.model';
import { containerSheetsPresent, insertSheets } from '../parts/insert-sheets';
import type { StyleSheet } from '../parts/insert-sheets';
import { patchElement } from '../parts/patch-element';
import { privacyChoicesLinkIconSvg } from '../parts/privacy-choices-link-icon.model';
import type { VElement } from '../parts/vnode.model';
import type { PromptClassNames } from '../prompt/prompt-class-names';
import type {
	PromptContainerType,
	PromptOptions,
	PromptProps,
} from '../prompt/prompt.model';
import {
	PROMPT_ID_PREFIX,
	promptIds,
	renderPageStatus,
	renderPrompt,
	renderRequiredLinks,
	renderSessionRows,
} from '../prompt/render-prompt';
import {
	resolveSessionPromptModel,
	sessionPresentation,
} from '../prompt/session-prompt.model';
import type { SessionPromptModel } from '../prompt/session-prompt.model';
import {
	DEFAULT_LABEL_ATTRIBUTE,
	ICON_CLASS_ATTRIBUTE,
	PRIVACY_CHOICES_LINK_ATTRIBUTE,
} from './sync-privacy-choices-links';

const CONTROL = 'data-inth-control';
const CARRIER = 'data-inth-carrier';
const TRIGGER_SELECTOR = '[data-inth-surface="trigger"]';
const ROOT_SELECTOR = `[data-testid="consent-banner-root"][${SESSION_BANNER_ATTRIBUTE}]`;
const PAGE_STATUS_SELECTOR = '[data-testid="consent-banner-announcement"]';
const REQUIRED_SELECTOR = `[data-testid="consent-persistent-links"][${SESSION_BANNER_ATTRIBUTE}]`;
/** Where focus goes after a choice (BNR-06), as the contract-1 prompt. */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];
/** Exits are 160ms; the controllers add their own slack. */
const EXIT_MS = 160;

/** Folding the choices without Save drops the draft; nothing else to close. */
const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

export interface SessionSurfaces {
	readonly controller: SurfaceController;
	readonly host: SurfaceHost;
	/** What the deprecated `acceptAll`, `rejectAll` and `save` do on contract 2 (§4.5). */
	readonly legacy: {
		press: (kind: 'accept-all' | 'reject-all') => Promise<void>;
		save: (consents: AstroConsentSaveInput) => void;
	};
	/** Render again when the open dialog changed. */
	sync: () => void;
	/** Render again on a page the router swapped in. */
	refresh: () => void;
	dispose: () => void;
}

export interface SessionSurfacesOptions {
	/** The integration's options the prompt reads, `presentation` included. */
	options: PromptOptions & { inlineStyles?: boolean };
	/** The page's kernel: the prompt's expansion and announcements live on its surface session. */
	kernel: ConsentKernel;
	/** Opens and closes the Privacy Choices dialog. */
	host: SurfaceHost;
	/** Whether the preference dialog is open; the banner steps aside. */
	dialogOpen: () => boolean;
	branding: () => ConsentSnapshot['branding'];
	nonce?: string;
}

interface SpotData {
	props: PromptProps;
	classNames: PromptClassNames;
}

/**
 * Without a `<ConsentBanner envelope>` spot the required links still
 * render, unstyled by class: the class maps are server-only.
 */
const NO_SPOT: SpotData = {
	classNames: {
		banner: {},
		button: {},
		card: {},
		dialog: {},
		drawer: {},
		expand: {},
		legalLinks: {},
		surface: {},
	},
	props: {},
};

const readSpot = function readSpot(spot: Element | null): SpotData {
	if (!spot) {
		return NO_SPOT;
	}
	try {
		const parsed = JSON.parse(
			spot.getAttribute(SESSION_PROMPT_SLOT_ATTRIBUTE) ?? ''
		) as Partial<SpotData> | null;
		return {
			classNames: { ...NO_SPOT.classNames, ...parsed?.classNames },
			props: parsed?.props ?? {},
		};
	} catch {
		return NO_SPOT;
	}
};

/**
 * The sheets of one container, each a chunk of its own, in cascade
 * order: the tokens, the buttons, the shell, then that container's.
 */
const CONTAINER_SHEETS: Record<PromptContainerType, () => Promise<StyleSheet>> =
	{
		banner: () => import('./strip-sheet'),
		card: () => import('@inth/sdk/ui/styles/sheets/card'),
		drawer: () => import('@inth/sdk/ui/styles/sheets/drawer'),
	};

const loadContainerSheets = (
	container: PromptContainerType
): Promise<StyleSheet[]> =>
	Promise.all([
		import('@inth/sdk/ui/styles/sheets/tokens'),
		import('@inth/sdk/ui/styles/sheets/button'),
		import('@inth/sdk/ui/styles/sheets/surface'),
		CONTAINER_SHEETS[container](),
	]);

/** The rows' rules: the in-place panel, then the dialog's rows over it. */
const loadPanelSheets = (): Promise<StyleSheet[]> =>
	Promise.all([
		import('@inth/sdk/ui/styles/sheets/expand'),
		import('@inth/sdk/ui/styles/sheets/dialog'),
	]);

/** The objection switches' rules, which the widget's sheets carry. */
const loadSwitchSheets = async (): Promise<StyleSheet[]> => [
	...(await import('../parts/widget-sheets')).WIDGET_SHEETS,
];

/** Which part a click landed in: the banner or the required links. */
type Origin = 'banner' | 'links';

/** A link or switch, by its control's kind in the view it was rendered from. */
const pressControl = function pressControl(
	actions: SurfaceBoundActions,
	host: SurfaceHost,
	state: SurfaceState,
	target: Element,
	id: string
): void {
	const shown = state.banner?.view.envelope ?? state.envelope;
	const kind = shown?.controls.find((c) => c.id === id)?.kind;
	if (kind === 'right-link') {
		actions.pressRight(id, host);
	} else if (kind === 'close') {
		actions.close();
	} else if (kind === 'objection-switch') {
		void actions.press(id, {
			value: target.getAttribute('aria-checked') !== 'true',
		});
	} else if (kind === 'notice-at-collection-link') {
		void actions.press(id);
	}
};

/** The set a legacy wrapper presses through: the banner's while it offers the control, else settings', as `custom-ui`. */
const legacyActions = function legacyActions(
	state: SurfaceState,
	control?: SurfaceControl
): SurfaceBoundActions {
	return (
		control?.layer === 'first' && state.banner
			? state.banner.actions
			: state.actions
	).as('custom-ui');
};

/** Adds the contract-2 stylesheet once, unless the server rendered it. */
const ensureStyles = function ensureStyles(nonce: string | undefined): void {
	if (document.querySelector(`[${SESSION_CSS_ATTRIBUTE}]`)) {
		return;
	}
	const style = document.createElement('style');
	style.setAttribute(SESSION_CSS_ATTRIBUTE, '');
	if (nonce) {
		style.nonce = nonce;
	}
	style.textContent = SESSION_CSS;
	document.head.append(style);
};

/** Build a detached element from a tree node, by patching an empty one. */
const build = function build(node: VElement): HTMLElement {
	const element = document.createElement(node.tag);
	patchElement(element, node);
	return element;
};

/** The stock opt-out icon: the only unfocusable SVG child of a stock link. */
const ICON_SELECTOR = ':scope > svg[focusable="false"]';

const warnedHostText = new Set<string>();

const isProduction = (): boolean => {
	try {
		return process.env.NODE_ENV === 'production';
	} catch {
		return false;
	}
};

/**
 * Puts the pack's words in a stock link, keeping its stock icon, as React
 * renders it under a session: its own default label, or the host's
 * slotted content, which is ignored with one development warning per
 * component (§5: host text only through the project's wording). Sets
 * `lang` when the pack kept the text in another language than the
 * surface's.
 */
const setPackLabel = function setPackLabel(
	element: HTMLElement,
	component: string,
	label: SurfaceLabel | null,
	language: string
): void {
	const text = label?.text ?? '';
	const icon = element.querySelector(ICON_SELECTOR);
	const rest = [...element.childNodes].filter((node) => node !== icon);
	const host = !element.hasAttribute(DEFAULT_LABEL_ATTRIBUTE);
	if (rest.length !== 1 || rest[0]?.nodeType !== Node.TEXT_NODE) {
		if (host && !warnedHostText.has(component) && !isProduction()) {
			warnedHostText.add(component);
			console.warn(
				`[inth] ${component}'s \`children\` is ignored under a contract-2 session: every word comes from the policy pack. Change it with the project's wording instead.`
			);
		}
		for (const node of rest) {
			node.remove();
		}
		element.append(text);
		// The label is the pack's from now on.
		element.setAttribute(DEFAULT_LABEL_ATTRIBUTE, '');
	} else if (rest[0].textContent !== text) {
		rest[0].textContent = text;
	}
	if (label && label.lang !== language) {
		element.setAttribute('lang', label.lang);
	} else {
		element.removeAttribute('lang');
	}
};

const matches = (query: string): boolean =>
	typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/**
 * Keeps every `<PrivacyChoicesLink />` in step with the session: shown
 * while the envelope requires a link or a right, with the CPPA opt-out
 * icon when a right asks for it. A click opens the Privacy Choices
 * dialog, whose rights section acts through the envelope's right links.
 */
const syncPrivacyChoicesLinks = function syncPrivacyChoicesLinks(
	state: SurfaceState
): void {
	const { persistent } = state;
	const rights = [...persistent.rights, ...(state.banner?.rights ?? [])];
	const iconRight = rights.find((right) => right.icon === OPT_OUT_ICON_KIND);
	const shows =
		state.envelope !== null &&
		(persistent.settings !== undefined ||
			rights.length > 0 ||
			state.rightEntries.length > 0);
	for (const link of document.querySelectorAll<HTMLElement>(
		`[${PRIVACY_CHOICES_LINK_ATTRIBUTE}]`
	)) {
		link.hidden = !shows;
		if (!shows) {
			link.removeAttribute('data-testid');
			continue;
		}
		link.setAttribute('data-testid', 'privacy-choices-link');
		// Contract 2 records rights through the envelope, never a
		// contract-1 opt-out variant.
		link.removeAttribute('data-opt-out-variant');
		link.removeAttribute('data-inth-rights');
		setPackLabel(
			link,
			'PrivacyChoicesLink',
			state.text.uiOf('link.privacy-choices'),
			state.text.language
		);
		const icon = link.querySelector(ICON_SELECTOR);
		if (!iconRight) {
			icon?.remove();
			continue;
		}
		if (!icon) {
			const iconClass = link.getAttribute(ICON_CLASS_ATTRIBUTE) ?? undefined;
			link.insertAdjacentHTML(
				'afterbegin',
				privacyChoicesLinkIconSvg(iconClass, iconClass !== undefined)
			);
		}
	}
};

type Phase = 'hidden' | 'shown' | 'leaving';

/**
 * Renders the banner and the required links and binds the triggers from
 * `session`, and keeps them in step with the controller.
 *
 * @param session - The page's contract-2 session.
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- One closure over the controller and what it rendered, as React's prompt surface.
export const attachSessionSurfaces = function attachSessionSurfaces(
	session: ControllerSession,
	surfaceOptions: SessionSurfacesOptions
): SessionSurfaces {
	const { host, options } = surfaceOptions;
	const controller = createSurfaceController(session, {
		presentation: sessionPresentation(options.presentation),
	});
	// The prompt's expansion and its status line, as React's prompt reads
	// them from the kernel's surface session.
	const surfaceSession = getSurfaceSession(surfaceOptions.kernel);
	const ids = promptIds(PROMPT_ID_PREFIX);
	const cleanups: (() => void)[] = [];
	const sheetsReady = new Set<string>();
	const sheetsLoading = new Set<string>();
	let phone = matches(PHONE_LAYOUT_QUERY);
	let root: HTMLElement | null = null;
	let required: HTMLElement | null = null;
	let releaseBlocking: (() => void) | null = null;
	let cancelExit: (() => void) | null = null;
	let pageRegion: LiveRegion | null = null;
	let disposed = false;
	let phase: Phase = 'hidden';
	/** Rows render once wanted: all-in-one, or once Customize opened them. */
	let panelWanted = false;
	let choicesWereShown = false;
	/** A choice was made here: announce it and return focus as the banner leaves. */
	let committed: string | null = null;
	let lastModel: SessionPromptModel | null = null;
	/** The model the banner last showed, which its exit keeps. */
	let shownModel: SessionPromptModel | null = null;
	/** The state the DOM was last rendered from; clicks act through it. */
	let rendered: { key: unknown[]; state: SurfaceState | null } = {
		key: [],
		state: null,
	};

	const release = (): void => {
		for (const cleanup of cleanups.splice(0)) {
			cleanup();
		}
	};

	const unblock = (): void => {
		releaseBlocking?.();
		releaseBlocking = null;
	};

	const layoutOf = (model: SessionPromptModel) =>
		phone ? model.container.phone : model.container.desktop;

	const optionsOpen = (model: SessionPromptModel): boolean =>
		layoutOf(model).flow === 'all-in-one' || surfaceSession.getState().expanded;

	/** Customize opens the session's settings in place (React's `inPlaceHost`). */
	const inPlaceHost: SurfaceHost = {
		closeSettings: () => surfaceSession.collapse(),
		openSettings: () => {
			const model = lastModel;
			if (!model || layoutOf(model).flow === 'all-in-one') {
				return;
			}
			panelWanted = true;
			surfaceSession.expand();
			surfaceSession.announce(model.session.announcements.expanded);
		},
	};

	/** A footer button: the first layer's set while folded, settings' (as `banner`) once open. */
	const act = function act(state: SurfaceState, action: SurfaceAction): void {
		const model = lastModel;
		if (!model) {
			return;
		}
		if (action === 'reject') {
			committed = model.session.announcements.rejected;
		} else if (action === 'dismiss') {
			committed = '';
		} else if (action !== 'customize') {
			committed = model.session.announcements.saved;
		}
		const actions = optionsOpen(model)
			? state.actions.as('banner')
			: (state.banner?.actions ?? state.actions);
		actions.act(action, inPlaceHost);
	};

	/**
	 * A click by what was clicked, through the action set of the state it
	 * was rendered from: a footer button, a settings row, then a control by
	 * its kind on the banner (`banner`) or the required links (`widget`).
	 */
	const dispatchClick = function dispatchClick(
		origin: Origin,
		clicked: Element
	): void {
		const { state } = rendered;
		if (!state) {
			return;
		}
		const button = clicked.closest('[data-action]');
		const action = button?.getAttribute('data-action');
		if (origin === 'banner' && action && action !== 'right') {
			act(state, action as SurfaceAction);
			return;
		}
		const target = clicked.closest(`[${CONTROL}]`);
		const id = target?.getAttribute(CONTROL);
		if (!(target && id)) {
			return;
		}
		if (
			target.getAttribute('data-testid')?.startsWith('consent-widget-switch-')
		) {
			state.actions
				.as('banner')
				.toggle(id, target.getAttribute('aria-checked') !== 'true');
			return;
		}
		if (id === 'links:settings') {
			host.openSettings();
			return;
		}
		const actions =
			origin === 'banner'
				? (state.banner?.actions ?? state.actions)
				: state.persistent.actions;
		pressControl(actions, host, state, target, id);
	};

	const onBannerClick = (event: Event): void =>
		dispatchClick('banner', event.target as Element);
	const onLinksClick = (event: Event): void =>
		dispatchClick('links', event.target as Element);

	const adopt = function adopt(
		current: HTMLElement | null,
		selector: string,
		onClick: (event: Event) => void
	): HTMLElement | null {
		if (current?.isConnected) {
			return current;
		}
		const found = document.querySelector<HTMLElement>(selector);
		found?.addEventListener('click', onClick);
		return found;
	};

	const drop = function drop(
		element: HTMLElement | null,
		onClick: (event: Event) => void
	): null {
		element?.removeEventListener('click', onClick);
		element?.remove();
		return null;
	};

	const bindAll = function bindAll(element: Element): void {
		for (const bound of element.querySelectorAll(`[${CONTROL}]`)) {
			const id = bound.getAttribute(CONTROL);
			if (id) {
				cleanups.push(controller.bind(id, bound));
			}
		}
		for (const carrier of element.querySelectorAll(`[${CARRIER}]`)) {
			cleanups.push(
				controller.observe(carrier.getAttribute(CARRIER) as CarrierId, carrier)
			);
		}
	};

	/** Whether a set of sheets is in; starts loading it if not. */
	const ensureSheets = function ensureSheets(
		key: string,
		present: () => boolean,
		load: () => Promise<StyleSheet[]>
	): boolean {
		if (sheetsReady.has(key)) {
			return true;
		}
		if (present()) {
			sheetsReady.add(key);
			return true;
		}
		if (!sheetsLoading.has(key)) {
			sheetsLoading.add(key);
			void (async () => {
				try {
					insertSheets(await load(), surfaceOptions.nonce);
				} catch {
					// An unstyled consent prompt beats a hidden one.
				}
				sheetsLoading.delete(key);
				sheetsReady.add(key);
				if (!disposed) {
					// oxlint-disable-next-line no-use-before-define -- Defined below; runs once the sheets land.
					refresh();
				}
			})();
		}
		return false;
	};

	/** Blocking (BNR-13): the shell is the modal boundary while the layout blocks. */
	const syncBlocking = function syncBlocking(
		element: HTMLElement,
		blocking: boolean
	): void {
		if (!blocking) {
			unblock();
			return;
		}
		if (releaseBlocking) {
			return;
		}
		const shell = element.querySelector<HTMLElement>(
			'[data-testid="consent-banner-shell"]'
		);
		const card = element.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (!shell) {
			return;
		}
		const unblockPage = attachPageBlock(element);
		const untrap = attachTopLayerTrap(shell, {
			initialFocus: card ?? 'first-tabbable',
		});
		releaseBlocking = () => {
			untrap();
			unblockPage();
		};
	};

	/** The page's status region, which outlives the banner (BNR-06). */
	const ensurePageStatus = function ensurePageStatus(
		model: SessionPromptModel,
		spot: Element
	): Element {
		let status = document.querySelector(PAGE_STATUS_SELECTOR);
		if (!status) {
			status = build(renderPageStatus(model));
			spot.after(status);
		}
		if (!pageRegion) {
			pageRegion = attachLiveRegion(status as HTMLElement);
		}
		return status;
	};

	/** After a choice: announce it on the page and move focus (BNR-06). */
	const settleCommit = function settleCommit(focusWasInside: boolean): void {
		const message = committed;
		committed = null;
		if (message === null || surfaceOptions.dialogOpen()) {
			return;
		}
		if (message) {
			pageRegion?.announce(message);
		}
		const active = document.activeElement;
		if (!active || active === document.body || focusWasInside) {
			restoreFocus({ fallbacks: RETURN_TARGETS });
		}
	};

	const removeRoot = function removeRoot(): void {
		unblock();
		cancelExit?.();
		cancelExit = null;
		const focusWasInside = Boolean(root?.contains(document.activeElement));
		root = drop(root, onBannerClick);
		phase = 'hidden';
		shownModel = null;
		if (surfaceSession.getState().expanded) {
			surfaceSession.collapse();
		}
		settleCommit(focusWasInside);
	};

	/** The prompt on the layout in force, patched in place or inserted after the spot. */
	const showPrompt = function showPrompt(
		model: SessionPromptModel,
		spot: Element,
		leaving: boolean
	): void {
		const layout = layoutOf(model);
		const open = optionsOpen(model);
		const injectStyles =
			options.inlineStyles !== false &&
			model.noStyle !== true &&
			Object.keys(model.classNames.surface).length > 0;
		if (open) {
			panelWanted = true;
		}
		// The rows' sheets load once the rows are wanted (Customize, or a side
		// Drawer from the start), as contract 1's options panel loads them.
		const panelStyled =
			!injectStyles ||
			(panelWanted &&
				ensureSheets(
					'panel',
					() =>
						document.querySelector('style[data-inth-styles="inth-dialog"]') !==
						null,
					loadPanelSheets
				));
		if (injectStyles && model.session.switches.length > 0) {
			ensureSheets(
				'switch',
				() =>
					document.querySelector('style[data-inth-styles="inth-widget"]') !==
					null,
				loadSwitchSheets
			);
		}
		const tree = renderPrompt(model, {
			expanded: surfaceSession.getState().expanded,
			ids,
			layout,
			panel:
				panelWanted && panelStyled
					? renderSessionRows(model, ids.prefix)
					: null,
			phase: leaving ? 'leaving' : 'shown',
			status: announcementText(surfaceSession.getState().announcement),
		});
		if (root) {
			patchElement(root, tree);
		} else {
			root = build(tree);
			root.addEventListener('click', onBannerClick);
			ensurePageStatus(model, spot).after(root);
		}
		root.hidden = false;
		root.setAttribute('data-inth-visible', 'true');
		if (leaving) {
			unblock();
			return;
		}
		shownModel = model;
		cleanups.push(controller.bind('surface', root));
		bindAll(root);
		syncBlocking(root, layout.blocking);
	};

	/** The required links, patched in place or inserted after the prompt. */
	const showRequired = function showRequired(
		links: VElement,
		spot: Element | null
	): void {
		if (required) {
			patchElement(required, links);
		} else {
			required = build(links);
			required.addEventListener('click', onLinksClick);
			const before = root ?? spot;
			if (before) {
				before.after(required);
			} else {
				document.body.append(required);
			}
		}
		bindAll(required);
	};

	/**
	 * Showing the choices in place loads the wording formatter; folding
	 * them without Save drops the draft (§3.4: nothing is recorded).
	 */
	const syncChoices = function syncChoices(
		model: SessionPromptModel | null,
		shows: boolean
	): void {
		const choicesShown = shows && model !== null && optionsOpen(model);
		if (choicesShown && !choicesWereShown) {
			controller.settingsOpened();
		} else if (!choicesShown && choicesWereShown && shows) {
			controller.closeSettings(NO_HOST);
		}
		choicesWereShown = choicesShown;
	};

	// oxlint-disable-next-line complexity -- The phase follows React's prompt surface step for step.
	const renderSurfaces = function renderSurfaces(state: SurfaceState): void {
		const spot = document.querySelector(`[${SESSION_PROMPT_SLOT_ATTRIBUTE}]`);
		const { props, classNames } = readSpot(spot);
		const model = resolveSessionPromptModel({
			branding: surfaceOptions.branding(),
			classNames,
			hostname: window.location.hostname,
			options,
			props,
			rights: surfaceOptions.kernel.getSnapshot().policyRule?.rights,
			state,
		});
		lastModel = model;
		root = adopt(root, ROOT_SELECTOR, onBannerClick);
		required = adopt(required, REQUIRED_SELECTOR, onLinksClick);
		if (root && phase === 'hidden') {
			phase = 'shown';
		}
		const injectStyles =
			options.inlineStyles !== false &&
			props.noStyle !== true &&
			Object.keys(classNames.surface).length > 0;
		const dialog = surfaceOptions.dialogOpen();
		// Under a session the banner shows from the first time a first layer
		// is due until it is answered, and gives way to the dialog (§4.3).
		// It waits for its container's sheets, unless it is already on
		// screen (the server rendered it with them).
		const wantsShow =
			model?.session.banner === true &&
			spot !== null &&
			!dialog &&
			(!injectStyles ||
				root !== null ||
				ensureSheets(
					model.presentation,
					() => containerSheetsPresent(model.presentation),
					() => loadContainerSheets(model.presentation)
				));
		if (model && layoutOf(model).flow === 'all-in-one') {
			panelWanted = true;
			if (surfaceSession.getState().expanded) {
				surfaceSession.collapse();
			}
		}
		syncChoices(model, wantsShow);
		const reducedMotion = matches('(prefers-reduced-motion: reduce)');
		if (wantsShow && model && spot) {
			cancelExit?.();
			cancelExit = null;
			phase = 'shown';
			showPrompt(model, spot, false);
		} else if (
			phase === 'shown' &&
			root &&
			shownModel &&
			spot &&
			!dialog &&
			!shownModel.disableAnimation &&
			!reducedMotion
		) {
			// Any end but the dialog plays the exit (PERM-05).
			phase = 'leaving';
			showPrompt(shownModel, spot, true);
			const leaving = root;
			cancelExit = afterMotion(
				leaving.querySelector('*') ?? leaving,
				() => {
					cancelExit = null;
					if (root === leaving) {
						removeRoot();
					}
				},
				{ duration: EXIT_MS, reducedMotion }
			);
		} else if (phase !== 'leaving' || dialog) {
			removeRoot();
		}
		const links = model ? renderRequiredLinks(model) : null;
		if (links) {
			showRequired(links, spot);
		} else {
			required = drop(required, onLinksClick);
		}
	};

	const syncTriggers = function syncTriggers(state: SurfaceState): void {
		const { settings } = state.persistent;
		for (const trigger of document.querySelectorAll<HTMLElement>(
			TRIGGER_SELECTOR
		)) {
			trigger.hidden = state.envelope === null;
			if (
				state.envelope !== null &&
				trigger.getAttribute('data-inth-dialog') !== 'iab'
			) {
				// The settings link's words, from the pack (`settingsLink.label`).
				setPackLabel(
					trigger,
					'ConsentDialogLink',
					settings
						? state.text.labelOf(settings)
						: state.text.uiOf('settingsLink.label'),
					state.text.language
				);
			}
			if (settings) {
				const label = state.text.labelOf(settings);
				trigger.setAttribute('aria-label', label?.text ?? '');
				if (label?.locked) {
					// A locked name is the pack's alone (§4.2).
					trigger.removeAttribute('aria-labelledby');
				}
				if (label && label.lang !== state.text.language) {
					trigger.setAttribute('lang', label.lang);
				}
				cleanups.push(
					controller.bind(settings.id, trigger),
					controller.observe('settingsLink', trigger)
				);
			}
		}
	};

	const sync = function sync(): void {
		if (disposed) {
			return;
		}
		const state = controller.getState();
		const key = [
			state,
			surfaceOptions.dialogOpen(),
			phone,
			sheetsReady.size,
			surfaceSession.getState(),
		];
		if (
			key.every((value, index) => value === rendered.key[index]) &&
			(root === null || root.isConnected) &&
			(required === null || required.isConnected)
		) {
			return;
		}
		release();
		rendered = { key, state };
		// Binding can make the session publish, which syncs again.
		renderSurfaces(state);
		syncTriggers(state);
		syncPrivacyChoicesLinks(state);
	};

	const refresh = function refresh(): void {
		rendered.key = [];
		sync();
	};

	// Escape folds the choices, never the banner (PERM-03, PERM-15).
	const onKeyDown = (event: KeyboardEvent): void => {
		const model = lastModel;
		if (
			phase !== 'shown' ||
			!model ||
			event.key !== 'Escape' ||
			event.defaultPrevented
		) {
			return;
		}
		const shell = root?.querySelector('[data-testid="consent-banner-shell"]');
		const outcome = surfaceSession.escape({
			blocking: layoutOf(model).blocking,
			focusInside: Boolean(shell?.contains(document.activeElement)),
		});
		if (outcome !== 'ignore') {
			event.preventDefault();
		}
	};
	document.addEventListener('keydown', onKeyDown);

	const media =
		typeof window.matchMedia === 'function'
			? window.matchMedia(PHONE_LAYOUT_QUERY)
			: null;
	// The server renders desktop; the browser switches, keeping every node.
	const onMedia = (): void => {
		phone = matches(PHONE_LAYOUT_QUERY);
		sync();
	};
	media?.addEventListener('change', onMedia);

	ensureStyles(surfaceOptions.nonce);
	const unsubscribe = controller.subscribe(sync);
	const unsubscribeSurface = surfaceSession.subscribe(sync);
	sync();
	// A tap on the server-rendered banner before this ran replays on the
	// envelope it was made on; Customize opens the choices in place.
	const stopTaps = replayEarlyTaps(controller, inPlaceHost);

	const legacy: SessionSurfaces['legacy'] = {
		async press(kind) {
			const state = controller.getState();
			const control = state.envelope?.controls.find((c) => c.kind === kind);
			if (control) {
				await legacyActions(state, control).press(control.id);
			}
		},
		save(consents) {
			const state = controller.getState();
			const controls = state.envelope?.controls ?? [];
			const { vendors, ...purposes } = consents;
			const draft: [string, boolean][] = [];
			for (const [purpose, value] of Object.entries(purposes)) {
				const id = `purpose:${purpose}`;
				if (typeof value === 'boolean' && controls.some((c) => c.id === id)) {
					draft.push([id, value]);
				}
			}
			for (const [vendor, value] of Object.entries(vendors ?? {})) {
				for (const control of controls) {
					if (
						control.kind === 'operation-switch' &&
						control.vendor === vendor
					) {
						draft.push([control.id, value]);
					}
				}
			}
			const actions = legacyActions(state);
			for (const [control, value] of draft) {
				actions.toggle(control, value);
			}
			actions.act('save', host);
		},
	};

	return {
		controller,
		dispose() {
			disposed = true;
			stopTaps();
			unsubscribe();
			unsubscribeSurface();
			document.removeEventListener('keydown', onKeyDown);
			media?.removeEventListener('change', onMedia);
			release();
			unblock();
			cancelExit?.();
			root = drop(root, onBannerClick);
			required = drop(required, onLinksClick);
			pageRegion?.();
			controller.dispose();
		},
		host,
		legacy,
		refresh,
		sync,
	};
};
