/**
 * The page's contract-2 surfaces: the shared surface controller
 * (`@inth/sdk/ui/utils/envelope-controller`) turned into the consent
 * prompt's Card, Banner or Drawer (the same markup `prompt.astro` renders,
 * from `../prompt/render-prompt`), the required links, the
 * `[data-inth-surface="trigger"]` controls bound to `links:settings`, and
 * the `<PrivacyChoicesLink>`s. Every decision is the controller's; this file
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
import {
	isOptOutConfirmationOpen,
	showConsentSurface,
	subscribeOptOutConfirmation,
	showsOptOutIcon,
} from '@inth/sdk/surface-actions';
import { announcementText } from '@inth/sdk/surface-state';
import {
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
	revealDisclosure,
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import type {
	FocusModality,
	LiveRegion,
} from '@inth/sdk/ui/primitives/surface';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import {
	generatePolicyAppearanceCSS,
	mergePolicyAppearanceTheme,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
} from '@inth/sdk/ui/theme';
import type { Theme } from '@inth/sdk/ui/theme';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	ControllerSession,
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { pressPanelRight } from '@inth/sdk/ui/utils/envelope-primitives';
import { SESSION_CSS } from '@inth/sdk/ui/utils/envelope-styles';
import {
	resolveSafeNoticeHref,
	rightExercised,
} from '@inth/sdk/ui/utils/envelope-surface';
import type {
	CarrierId,
	SurfaceAction,
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
import { OPT_OUT_ICON_KIND } from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import type {
	AstroConsentSaveInput,
	ConsentDialogKind,
} from '../astro-consent-client.model';
import {
	SESSION_BANNER_ATTRIBUTE,
	SESSION_CSS_ATTRIBUTE,
	SESSION_PROMPT_SLOT_ATTRIBUTE,
} from '../banner/prompt-slot.model';
import { isIabPolicy } from '../libs/iab-unavailable.model';
import {
	brandingSheetsPresent,
	containerSheetsPresent,
	insertSheets,
} from '../parts/insert-sheets';
import type { StyleSheet } from '../parts/insert-sheets';
import { patchElement } from '../parts/patch-element';
import {
	PRIVACY_CHOICES_ICON_KIND_ATTRIBUTE,
	privacyChoicesLinkChoicemarkSvg,
	privacyChoicesLinkIconSvg,
} from '../parts/privacy-choices-link-icon.model';
import type { PrivacyChoicesLinkIconKind } from '../parts/privacy-choices-link-icon.model';
import type { VElement } from '../parts/vnode.model';
import { followConfirmation } from '../prompt/privacy-choices-views';
import type { ViewEnv } from '../prompt/privacy-choices-views';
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
} from '../prompt/render-prompt';
import {
	isFirstLayerObjection,
	renderSessionPanel,
	sessionPanelOf,
	sessionRightTestIds,
} from '../prompt/session-panel';
import { resolveSessionPromptModel } from '../prompt/session-prompt.model';
import type { SessionPromptModel } from '../prompt/session-prompt.model';

/** Marks a stock `<PrivacyChoicesLink />`. */
export const PRIVACY_CHOICES_LINK_ATTRIBUTE = 'data-inth-privacy-choices-link';

/** Marks a standalone `<NoticeAtCollectionLink />`. */
export const NOTICE_AT_COLLECTION_LINK_ATTRIBUTE =
	'data-inth-notice-at-collection-link';

/**
 * On a `<PrivacyChoicesLink />` that shows a right's title: the right link
 * a click presses, as the persistent link with that title does.
 */
const PRIVACY_CHOICES_RIGHT_ATTRIBUTE = 'data-inth-right-control';
const PRIVACY_CHOICES_STATUS_TEST_ID = 'privacy-choices-link-status';
const PRIVACY_CHOICES_NOTICE_ATTRIBUTE = 'data-inth-privacy-choices-notice';
const PRIVACY_CHOICES_SIGNAL_ATTRIBUTE = 'data-inth-privacy-choices-signal';
const NOTICE_HREF_ATTRIBUTE = 'data-inth-notice-href';

/** Marks a link that shows the resolved label, not slotted content. */
export const DEFAULT_LABEL_ATTRIBUTE = 'data-inth-default-label';

/** The opt-out icon's classes, or none under `noStyle`. */
export const ICON_CLASS_ATTRIBUTE = 'data-inth-icon-class';

/** The choicemark's classes, or none under `noStyle`. */
export const CHOICEMARK_CLASS_ATTRIBUTE = 'data-inth-choicemark-class';

/** Marks an icon-only trigger whose children must not be overwritten with text. */
export const ICON_ONLY_ATTRIBUTE = 'data-inth-icon-only';

const CONTROL = 'data-inth-control';
const CARRIER = 'data-inth-carrier';
const TRIGGER_SELECTOR = '[data-inth-surface="trigger"]';
const OPT_OUT_CONFIRMATION_HOST_SELECTOR =
	'[data-inth-opt-out-confirmation-host]';
const ROOT_SELECTOR = `[data-testid="consent-banner-root"][${SESSION_BANNER_ATTRIBUTE}]`;
const PAGE_STATUS_SELECTOR = '[data-testid="consent-banner-announcement"]';
/** Where focus goes after a choice (BNR-06), as the contract-1 prompt. */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];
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
		press: (kind: 'accept-all' | 'reject-all') => Promise<boolean>;
		save: (consents: AstroConsentSaveInput) => void;
	};
	/** Render again when the open dialog changed. */
	sync: () => void;
	/** Render again on a page the router swapped in. */
	refresh: () => void;
	/**
	 * Press the right link `control` as the persistent link does. `false`
	 * when nothing is rendered yet or the rendered envelope has no right
	 * link `control`, so nothing was pressed.
	 */
	pressRight: (control: string) => boolean;
	dispose: () => void;
}

export interface SessionSurfacesOptions {
	/** The integration's options the prompt reads. */
	options: PromptOptions & {
		colorScheme?: 'light' | 'dark' | 'system' | 'none' | null;
		inlineStyles?: boolean;
	};
	/** The page's kernel: the prompt's expansion and announcements live on its surface session. */
	kernel: ConsentKernel;
	/** Opens and closes the Privacy Choices settings. */
	host: SurfaceHost;
	/** Whether an external/IAB dialog island is open; the banner steps aside. */
	dialogOpen: () => boolean;
	/** Whether the banner itself is reopened as preferences settings. */
	reopened?: () => boolean;
	/** Suppress the ordinary session banner when another surface (such as IAB TCF) owns the first layer. */
	suppressBanner?: () => boolean;
	branding: () => ConsentSnapshot['branding'] | undefined;
	/** Effective theme with any assigned experiment arm merged over `options.theme`. */
	theme?: () => Theme | undefined;
	nonce?: string;
}

interface SpotData {
	props: PromptProps;
	classNames: PromptClassNames;
}

/**
 * Without a `<ConsentBanner envelope>` spot the required links still
 * render with the shared `rightLink` class that `inth-links` styles.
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
		pill: {},
		surface: {
			rightLink: surfaceStyles.rightLink,
		},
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
		pill: () => import('@inth/sdk/ui/styles/sheets/pill'),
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

/** The branding tag's rules: the tokens and the tag sheet, for `noStyle` prompts. */
const loadBrandingSheets = (): Promise<StyleSheet[]> =>
	Promise.all([
		import('@inth/sdk/ui/styles/sheets/tokens'),
		import('@inth/sdk/ui/styles/sheets/branding'),
	]);

/**
 * Presses the right link `id` as the persistent link does. `false` when the
 * rendered envelope has no right link `id`, so nothing was pressed.
 */
const pressPersistentRight = function pressPersistentRight(
	state: SurfaceState | null | undefined,
	host: SurfaceHost,
	id: string
): boolean {
	const kind = state?.envelope?.controls.find((c) => c.id === id)?.kind;
	if (!state || kind !== 'right-link') {
		return false;
	}
	state.persistent.actions.pressRight(id, host);
	return true;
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

/** The stock link icon (opt-out or choicemark): its only unfocusable SVG child. */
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
				`[inth] ${component}'s \`children\` is ignored under a contract-2 session: every word comes from the policy. Change it with the project's wording instead.`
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

/** Whether `node` contains any non-whitespace text outside `<svg>` elements. */
const hasNonSvgText = function hasNonSvgText(node: Node): boolean {
	for (const child of node.childNodes) {
		if (child.nodeType === Node.TEXT_NODE) {
			if (child.textContent && child.textContent.trim().length > 0) {
				return true;
			}
		} else if (child.nodeType === Node.ELEMENT_NODE) {
			const element = child as Element;
			if (element.tagName.toLowerCase() === 'svg') {
				continue;
			}
			if (hasNonSvgText(element)) {
				return true;
			}
		}
	}
	return false;
};

/**
 * Whether a `[data-inth-surface="trigger"]` is an icon-only button whose
 * icon children must be preserved instead of replaced with `"Privacy settings"`.
 */
const isIconOnlyTrigger = function isIconOnlyTrigger(
	element: HTMLElement
): boolean {
	if (element.hasAttribute(ICON_ONLY_ATTRIBUTE)) {
		return true;
	}
	if (element.hasAttribute(DEFAULT_LABEL_ATTRIBUTE)) {
		return false;
	}
	const hasAccessibleName =
		Boolean(element.getAttribute('aria-label')?.trim()) ||
		Boolean(element.getAttribute('aria-labelledby')?.trim());
	return (
		hasAccessibleName && element.children.length > 0 && !hasNonSvgText(element)
	);
};

const matches = (query: string): boolean =>
	typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/**
 * The right a `<PrivacyChoicesLink />` is named after, and whether it asks
 * for the CPPA opt-out icon: the marked right, else the only persistent
 * right, else the only right.
 */
const resolveAstroPrivacyLinkRight = function resolveAstroPrivacyLinkRight(
	persistentRights: SurfaceState['persistent']['rights'],
	allRights: SurfaceState['persistent']['rights']
) {
	const iconRight = allRights.find((right) => right.icon === OPT_OUT_ICON_KIND);
	if (iconRight !== undefined) {
		return { hasIcon: true, primaryRight: iconRight };
	}
	if (persistentRights.length === 1) {
		return { hasIcon: false, primaryRight: persistentRights[0] };
	}
	if (persistentRights.length === 0 && allRights.length === 1) {
		return { hasIcon: false, primaryRight: allRights[0] };
	}
	return { hasIcon: false, primaryRight: undefined };
};

/**
 * California's opt-out icon after the label when a right asks for it, the
 * choicemark before it otherwise. Keeps the server's icon when it is
 * already the right kind, so hydration does not redraw it.
 */
const syncPrivacyChoicesLinkIcon = function syncPrivacyChoicesLinkIcon(
	link: HTMLElement,
	hasIcon: boolean
): void {
	const kind: PrivacyChoicesLinkIconKind = hasIcon ? 'opt-out' : 'choicemark';
	const icon = link.querySelector(ICON_SELECTOR);
	if (icon?.getAttribute(PRIVACY_CHOICES_ICON_KIND_ATTRIBUTE) === kind) {
		// The opt-out icon follows the label, as in the persistent privacy
		// links; the choicemark leads it.
		if (hasIcon && icon !== link.lastChild) {
			link.append(icon);
		} else if (!hasIcon && icon !== link.firstChild) {
			link.prepend(icon);
		}
		return;
	}
	icon?.remove();
	const classAttribute = hasIcon
		? ICON_CLASS_ATTRIBUTE
		: CHOICEMARK_CLASS_ATTRIBUTE;
	const className = link.getAttribute(classAttribute) ?? undefined;
	const svg = hasIcon
		? privacyChoicesLinkIconSvg
		: privacyChoicesLinkChoicemarkSvg;
	link.insertAdjacentHTML(
		hasIcon ? 'beforeend' : 'afterbegin',
		svg(className, className !== undefined)
	);
};

const setControlText = function setControlText(
	element: HTMLElement,
	label: SurfaceLabel | null,
	surfaceLanguage: string
): void {
	if (!label) {
		element.textContent = '';
		return;
	}
	if (label.lang === surfaceLanguage) {
		element.textContent = label.text;
		return;
	}
	const span = document.createElement('span');
	span.lang = label.lang;
	span.dir = getTextDirection(label.lang);
	span.textContent = label.text;
	element.replaceChildren(span);
};

/** The status after a link, as the persistent link shows it for its right. */
const syncPrivacyChoicesStatus = function syncPrivacyChoicesStatus(
	link: HTMLElement,
	text: string | null
): HTMLElement | null {
	const next = link.nextElementSibling;
	const status =
		next?.getAttribute('data-testid') === PRIVACY_CHOICES_STATUS_TEST_ID
			? (next as HTMLElement)
			: null;
	if (text === null) {
		status?.remove();
		return null;
	}
	if (status) {
		status.textContent = text;
		return status;
	}
	const output = document.createElement('output');
	output.setAttribute('data-testid', PRIVACY_CHOICES_STATUS_TEST_ID);
	output.textContent = text;
	link.after(output);
	return output;
};

const syncPrivacyChoicesNotice = function syncPrivacyChoicesNotice(
	afterElement: HTMLElement,
	link: HTMLElement,
	state: SurfaceState,
	control: SurfaceControl | undefined,
	controller: SurfaceController,
	cleanups: (() => void)[],
	fallbackPrivacyHref?: string
): HTMLElement | null {
	const next = afterElement.nextElementSibling;
	const existing = next?.hasAttribute(PRIVACY_CHOICES_NOTICE_ATTRIBUTE)
		? (next as HTMLAnchorElement)
		: null;
	if (!control) {
		existing?.remove();
		return null;
	}
	const anchor = existing ?? document.createElement('a');
	anchor.setAttribute(PRIVACY_CHOICES_NOTICE_ATTRIBUTE, '');
	anchor.setAttribute(CARRIER, 'noticeAtCollection');
	anchor.setAttribute(CONTROL, control.id);
	anchor.setAttribute('data-testid', `consent-control-${control.id}`);
	anchor.setAttribute(
		'href',
		resolveSafeNoticeHref(state.noticeHref, fallbackPrivacyHref)
	);
	if (link.className) {
		anchor.className = link.className;
	} else {
		anchor.removeAttribute('class');
	}
	setControlText(
		anchor,
		state.text.persistentLinkLabelOf(control),
		state.text.language
	);
	if (!existing) {
		afterElement.after(anchor);
	}
	cleanups.push(
		controller.bind(control.id, anchor),
		controller.observe('noticeAtCollection', anchor)
	);
	return anchor;
};

const syncPrivacyChoicesSignal = function syncPrivacyChoicesSignal(
	afterElement: HTMLElement,
	state: SurfaceState,
	control: SurfaceControl | undefined,
	controller: SurfaceController,
	cleanups: (() => void)[]
): void {
	const next = afterElement.nextElementSibling;
	const existing = next?.hasAttribute(PRIVACY_CHOICES_SIGNAL_ATTRIBUTE)
		? (next as HTMLElement)
		: null;
	if (!control) {
		existing?.remove();
		return;
	}
	const output = existing ?? document.createElement('output');
	output.setAttribute(PRIVACY_CHOICES_SIGNAL_ATTRIBUTE, '');
	output.setAttribute(CONTROL, control.id);
	output.setAttribute('data-testid', 'consent-control-signal-status');
	setControlText(output, state.text.labelOf(control), state.text.language);
	if (!existing) {
		afterElement.after(output);
	}
	cleanups.push(controller.bind(control.id, output));
};

const syncStandaloneNoticeLinks = function syncStandaloneNoticeLinks(
	state: SurfaceState,
	controller: SurfaceController,
	cleanups: (() => void)[],
	fallbackPrivacyHref?: string
): void {
	const standaloneNotice = state.persistent.noticeAtCollection;
	for (const anchor of document.querySelectorAll<HTMLAnchorElement>(
		`[${NOTICE_AT_COLLECTION_LINK_ATTRIBUTE}]`
	)) {
		anchor.hidden = !standaloneNotice;
		if (!standaloneNotice) {
			anchor.removeAttribute('data-testid');
			anchor.removeAttribute(CONTROL);
			continue;
		}
		anchor.setAttribute(CARRIER, 'noticeAtCollection');
		anchor.setAttribute(CONTROL, standaloneNotice.id);
		anchor.setAttribute(
			'data-testid',
			`consent-control-${standaloneNotice.id}`
		);
		anchor.setAttribute(
			'href',
			resolveSafeNoticeHref(
				anchor.getAttribute(NOTICE_HREF_ATTRIBUTE),
				state.noticeHref,
				fallbackPrivacyHref
			)
		);
		setControlText(
			anchor,
			state.text.persistentLinkLabelOf(standaloneNotice),
			state.text.language
		);
		cleanups.push(
			controller.bind(standaloneNotice.id, anchor),
			controller.observe('noticeAtCollection', anchor)
		);
	}
};

const syncOnePrivacyChoicesLink = function syncOnePrivacyChoicesLink(input: {
	readonly cleanups: (() => void)[];
	readonly controller: SurfaceController;
	readonly dialog: ConsentDialogKind;
	readonly fallbackPrivacyHref?: string;
	readonly hasIcon: boolean;
	readonly link: HTMLElement;
	readonly linkLabel: () => SurfaceLabel;
	readonly pressedRight: SurfaceControl | undefined;
	readonly shows: boolean;
	readonly state: SurfaceState;
}): void {
	const {
		cleanups,
		controller,
		dialog,
		fallbackPrivacyHref,
		hasIcon,
		link,
		linkLabel,
		pressedRight,
		shows,
		state,
	} = input;
	const { persistent } = state;
	link.hidden = !shows;
	if (!shows) {
		link.removeAttribute('data-testid');
		link.removeAttribute(PRIVACY_CHOICES_RIGHT_ATTRIBUTE);
		syncPrivacyChoicesStatus(link, null);
		const noticeAnchor = syncPrivacyChoicesNotice(
			link,
			link,
			state,
			persistent.noticeAtCollection,
			controller,
			cleanups
		);
		syncPrivacyChoicesSignal(
			noticeAnchor ?? link,
			state,
			persistent.signalStatus,
			controller,
			cleanups
		);
		return;
	}
	if (pressedRight) {
		link.setAttribute(PRIVACY_CHOICES_RIGHT_ATTRIBUTE, pressedRight.id);
	} else {
		link.removeAttribute(PRIVACY_CHOICES_RIGHT_ATTRIBUTE);
	}
	const statusEl = syncPrivacyChoicesStatus(
		link,
		pressedRight && rightExercised(pressedRight)
			? ` ${state.exercisedText}`
			: null
	);
	link.setAttribute('data-testid', 'privacy-choices-link');
	link.setAttribute('data-inth-dialog', dialog);
	// Contract 2 records rights through the envelope, never a
	// contract-1 opt-out variant.
	link.removeAttribute('data-opt-out-variant');
	link.removeAttribute('data-inth-rights');
	setPackLabel(link, 'PrivacyChoicesLink', linkLabel(), state.text.language);
	syncPrivacyChoicesLinkIcon(link, hasIcon);
	const noticeAnchor = syncPrivacyChoicesNotice(
		statusEl ?? link,
		link,
		state,
		persistent.noticeAtCollection,
		controller,
		cleanups,
		fallbackPrivacyHref
	);
	syncPrivacyChoicesSignal(
		noticeAnchor ?? statusEl ?? link,
		state,
		persistent.signalStatus,
		controller,
		cleanups
	);
};

/**
 * Keeps every `<PrivacyChoicesLink />` and `<NoticeAtCollectionLink />` in
 * step with the session: shown while the envelope requires a link or a right,
 * with the CPPA opt-out icon when a right asks for it and the choicemark
 * otherwise. When it shows a right's title, a click exercises that right as
 * the persistent link does (see {@link PRIVACY_CHOICES_RIGHT_ATTRIBUTE}) and
 * the right's status follows the link. When the policy includes a Notice at
 * Collection or signal-status control (such as California), those controls
 * render beside the link with their real carrier and bindings.
 */
const syncPrivacyChoicesLinks = function syncPrivacyChoicesLinks(
	state: SurfaceState,
	dialog: ConsentDialogKind,
	controller: SurfaceController,
	cleanups: (() => void)[],
	fallbackPrivacyHref?: string
): void {
	const { persistent } = state;
	const persistentRights = persistent.rights;
	const rights = [...persistentRights, ...(state.banner?.rights ?? [])];
	const { hasIcon, primaryRight } = resolveAstroPrivacyLinkRight(
		persistentRights,
		rights
	);
	const shows =
		state.envelope !== null &&
		(persistent.settings !== undefined ||
			// Settings with nothing to show would open nothing.
			(state.settings?.orderedActions.length ?? 0) > 0 ||
			state.rowViews.length > 0 ||
			rights.length > 0 ||
			state.rightEntries.length > 0);
	const primaryLabel =
		shows && primaryRight
			? state.text.persistentLinkLabelOf(primaryRight)
			: null;
	const pressedRight =
		primaryRight && primaryLabel && primaryLabel.text !== ''
			? primaryRight
			: undefined;
	// Read for a shown link only: a slot the pack did not send is reported
	// when it is looked up, and a page with no link needs no label.
	const fallbackSlot =
		rights.length || state.rightEntries.length
			? 'link.privacy-choices'
			: 'settingsLink.label';
	const linkLabel = () =>
		pressedRight && primaryLabel ? primaryLabel : state.text.uiOf(fallbackSlot);
	for (const link of document.querySelectorAll<HTMLElement>(
		`[${PRIVACY_CHOICES_LINK_ATTRIBUTE}]`
	)) {
		syncOnePrivacyChoicesLink({
			cleanups,
			controller,
			dialog,
			fallbackPrivacyHref,
			hasIcon: showsOptOutIcon(hasIcon, state.appearance),
			link,
			linkLabel,
			pressedRight,
			shows,
			state,
		});
	}
	syncStandaloneNoticeLinks(state, controller, cleanups, fallbackPrivacyHref);
};

type Phase = 'hidden' | 'shown';

/**
 * Customize waits this long for the options to render folded before it
 * opens them anyway, so the press is always answered (React's
 * `OPEN_WAIT_MS`).
 */
const OPEN_WAIT_MS = 200;

/** A hold whose press core never answers lets go after this long. */
const CHOICE_LIMIT_MS = 5000;

/**
 * A choice pressed on the prompt: it renders as it stood at the press, and
 * takes no input, until core has answered (React's `choice`).
 */
/** One press, which its answer is matched with. */
interface PressToken {
	readonly press: number;
}

interface Hold {
	readonly token: PressToken;
	readonly model: SessionPromptModel;
	readonly state: SurfaceState;
	readonly expanded: boolean;
	/** Made in reopened settings: the exit keeps showing them. */
	readonly reopened: boolean;
	/** The policy hash of the banner it was made on. */
	readonly policy: string | undefined;
	/** The button that made it, which takes focus back if core refuses. */
	readonly pressed: HTMLElement | null;
	readonly timer: ReturnType<typeof setTimeout>;
}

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
	const { host, options, kernel } = surfaceOptions;
	// A host's own Close or Continue (`session.dismiss`) ends the banner
	// too: the controller follows every dismissal core accepts.
	const controller = createSurfaceController(session);
	// The prompt's expansion and its status line, as React's prompt reads
	// them from the kernel's surface session.
	const surfaceSession = getSurfaceSession(kernel);
	const ids = promptIds(PROMPT_ID_PREFIX);
	const cleanups: (() => void)[] = [];
	const sheetsReady = new Set<string>();
	const sheetsFailed = new Set<string>();
	const sheetsLoading = new Set<string>();
	let phone = matches(PHONE_LAYOUT_QUERY);
	let root: HTMLElement | null = null;
	let releaseBlocking: (() => void) | null = null;
	let releaseFades: (() => void) | null = null;
	let cancelReveal: (() => void) | null = null;
	let pageRegion: LiveRegion | null = null;
	let disposed = false;
	let phase: Phase = 'hidden';
	/** Whether the prompt showed after the page painted, decided each time it shows. */
	let lateEntry = false;
	/** Rows render once wanted: all-in-one, or once Customize asked for them. */
	let panelWanted = false;
	/** The options rendered with their rules, folded or open. */
	let panelReady = false;
	/** Customize waits for the options to render folded, then opens them. */
	let pendingOpen = false;
	let openDeadline: ReturnType<typeof setTimeout> | undefined;
	let pendingPanelFocus: FocusModality | null = null;
	let pendingExpandFocus = false;
	let cancelPanelFocus: (() => void) | null = null;
	let wasExpanded = false;
	let wasReopened = false;
	let settingsOpener: Element | null = null;
	let choicesWereShown = false;
	let fallbackClassNames: PromptClassNames | null = null;
	let fallbackClassNamesLoading = false;
	/** The categories whose vendor table is open, and the one to bring into view. */
	const openVendors = new Set<string>();
	let revealing: string | null = null;
	/** Each rights row's confirmation as last rendered, for focus and nudges. */
	const confirmations = new Map<string, { wasOpen: boolean; nudges: number }>();
	/** The choice in flight, which the prompt renders until core answers. */
	let hold: Hold | null = null;
	/**
	 * What a recorded choice announces as the banner leaves (BNR-06). Set
	 * only once core recorded the press, so a press it refuses, or one the
	 * banner left without, says nothing.
	 */
	let committed: string | null = null;
	/** Presses made on a banner that was replaced: their answer says nothing. */
	const dropped = new WeakSet<PressToken>();
	let presses = 0;
	let lastModel: SessionPromptModel | null = null;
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

	const isReopened = (state: SurfaceState | null): boolean =>
		surfaceOptions.reopened?.() === true &&
		state !== null &&
		state.envelope !== null &&
		(state.settings !== null ||
			state.rightEntries.length > 0 ||
			state.envelope.controls.length > 0);

	const asSettingsNow = (state: SurfaceState | null): boolean =>
		hold?.reopened ?? isReopened(state);

	const expandedNow = (
		model: SessionPromptModel,
		state: SurfaceState | null = rendered.state
	): boolean =>
		layoutOf(model).flow !== 'all-in-one' &&
		(hold
			? hold.expanded
			: surfaceSession.getState().expanded || isReopened(state));

	const optionsOpen = (
		model: SessionPromptModel,
		state: SurfaceState | null = rendered.state
	): boolean =>
		layoutOf(model).flow === 'all-in-one' || expandedNow(model, state);

	const ensureFallbackClassNames = (): PromptClassNames | null => {
		if (fallbackClassNames) {
			return fallbackClassNames;
		}
		if (!fallbackClassNamesLoading) {
			fallbackClassNamesLoading = true;
			void (async () => {
				try {
					const mod = await import('../prompt/prompt-class-names');
					fallbackClassNames = mod.sessionPromptClassNames;
				} catch {
					fallbackClassNames = NO_SPOT.classNames;
				}
				fallbackClassNamesLoading = false;
				if (!disposed) {
					// oxlint-disable-next-line no-use-before-define -- Defined below; runs asynchronously after dynamic import.
					refresh();
				}
			})();
		}
		return null;
	};

	const effectiveTheme = (): Theme | undefined =>
		surfaceOptions.theme ? surfaceOptions.theme() : options.theme;

	const viewEnv = (model: SessionPromptModel): ViewEnv => ({
		classNames: model.classNames,
		noStyle: model.noStyle,
		theme: effectiveTheme(),
	});

	const refresh = function refresh(): void {
		rendered.key = [];
		// oxlint-disable-next-line no-use-before-define -- Defined below; runs once a render is due.
		sync();
	};

	const cancelPendingOpen = (): void => {
		pendingOpen = false;
		clearTimeout(openDeadline);
	};

	/** Opens the options in place and says so. */
	const openOptions = (): void => {
		const model = lastModel;
		surfaceSession.expand();
		if (model) {
			surfaceSession.announce(model.session.announcements.expanded);
		}
	};

	/**
	 * Customize: the options render folded with their rules, then open, so
	 * the height animates from the folded panel (React's `expand`). A
	 * collapsed Banner has no folded panel and opens at once; a load slower
	 * than {@link OPEN_WAIT_MS} opens as before.
	 */
	const expand = (event?: Event): void => {
		const model = lastModel;
		if (!model || hold || layoutOf(model).flow === 'all-in-one') {
			return;
		}
		panelWanted = true;
		pendingPanelFocus = readFocusModality(event);
		const barCollapsed =
			(layoutOf(model).type === 'banner' || layoutOf(model).type === 'pill') &&
			!expandedNow(model);
		if (panelReady || barCollapsed) {
			openOptions();
			return;
		}
		pendingOpen = true;
		clearTimeout(openDeadline);
		openDeadline = setTimeout(() => {
			if (pendingOpen) {
				pendingOpen = false;
				openOptions();
			}
		}, OPEN_WAIT_MS);
		refresh();
	};

	/**
	 * Customize opens the session's settings in place (React's
	 * `inPlaceHost`). The choice that closes them answers the banner, which
	 * leaves as it is shown: nothing folds first.
	 */
	const inPlaceHost: SurfaceHost = {
		closeSettings: () => undefined,
		openSettings: () => expand(),
	};

	/** Lets go of `token`'s hold; a refused press gives focus back to its button. */
	const releaseHold = function releaseHold(
		token: PressToken,
		refocus: boolean
	): void {
		if (hold?.token !== token) {
			return;
		}
		const { pressed, timer } = hold;
		clearTimeout(timer);
		hold = null;
		refresh();
		const active = document.activeElement;
		if (refocus && root && (!active || active === document.body)) {
			const card = root.querySelector<HTMLElement>(
				'[data-testid="consent-banner-card"]'
			);
			(pressed?.isConnected ? pressed : card)?.focus({ preventScroll: true });
		}
	};

	/**
	 * Holds the prompt as it stands from a press until core has answered it
	 * (`answer` resolves whether it was recorded). `said` is what the press
	 * announces once recorded (`''`: nothing).
	 */
	const heldUntil = function heldUntil(
		said: string,
		answer: () => Promise<boolean>,
		reopened = false
	): void {
		const model = lastModel;
		const { state } = rendered;
		if (!(model && state)) {
			return;
		}
		cancelPendingOpen();
		presses += 1;
		const token: PressToken = { press: presses };
		const active = deepActiveElement(document);
		hold = {
			expanded: expandedNow(model, state),
			model,
			policy: state.banner?.policy,
			pressed:
				active instanceof HTMLElement && root?.contains(active) ? active : null,
			reopened,
			state,
			timer: setTimeout(() => releaseHold(token, false), CHOICE_LIMIT_MS),
			token,
		};
		refresh();
		void (async () => {
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			}
			if (disposed || dropped.has(token)) {
				return;
			}
			if (!recorded) {
				// Refused (the view changed under it) or failed: the banner
				// stays, shows what it has now and has nothing to announce.
				releaseHold(token, true);
				return;
			}
			committed = said;
			if (phase === 'hidden') {
				// The banner already left: say it now.
				// oxlint-disable-next-line no-use-before-define -- Defined below.
				settleCommit(false);
			}
		})();
	};

	/** A footer button: the first layer's set, or settings' once options are open or reopened. */
	const act = function act(
		state: SurfaceState,
		action: SurfaceAction,
		layer: 'first' | 'settings',
		asSettings = false
	): void {
		const model = lastModel;
		if (!model) {
			return;
		}
		const baseActions =
			layer === 'settings'
				? state.actions
				: (state.banner?.actions ?? state.actions);
		const actions = baseActions.as(asSettings ? 'dialog' : 'banner');
		const actionHost = asSettings ? host : inPlaceHost;
		if (action === 'customize') {
			actions.act(action, actionHost);
			return;
		}
		const { announcements } = model.session;
		let said = announcements.saved;
		if (action === 'reject') {
			said = announcements.rejected;
		} else if (action === 'dismiss') {
			said = '';
		}
		heldUntil(said, () => actions.acted(action, actionHost), asSettings);
	};

	/** Close: ends the prompt as the pack says closing does, announcing nothing. */
	const closeNow = function closeNow(state: SurfaceState): void {
		const actions = state.banner?.actions;
		if (actions) {
			heldUntil('', () => actions.closed(), false);
		}
	};

	/** A category or vendor switch: a first-layer objection presses on the banner's view. */
	const toggle = function toggle(
		state: SurfaceState,
		control: string,
		on: boolean,
		source: 'banner' | 'dialog'
	): void {
		if (
			source === 'banner' &&
			isFirstLayerObjection(sessionPanelOf(state, source), control)
		) {
			void state.banner?.actions.press(control, { value: on });
		} else {
			state.actions.as(source).toggle(control, on);
		}
	};

	/** A rights row option, as React's `SessionRightsRows` presses it. */
	const pressRight = function pressRight(
		state: SurfaceState,
		key: string,
		option: 'protect' | 'allow',
		source: 'banner' | 'dialog'
	): void {
		const panel = sessionPanelOf(state, source);
		const right = panel.rights.find((r) => r.key === key);
		if (!right) {
			return;
		}
		const asked = right.confirming;
		const press = pressPanelRight(state.actions.as(source), right, option);
		if (press.outcome === 'cancel') {
			// Opt out with the question open: it stays opted out.
			controller.cancelOptBackIn();
			return;
		}
		if (press.outcome === 'confirm' && asked) {
			// Asked again with the question open: say it again.
			surfaceSession.announce(panel.copy.confirmTitle);
		}
		void (async () => {
			// Say "saved" once core has recorded the opt-out, never for a
			// press it refused.
			if (press.recorded && (await press.recorded)) {
				surfaceSession.announce(state.text.ui('announce.saved'));
			}
		})();
	};

	const confirmOptBackIn = async function confirmOptBackIn(
		state: SurfaceState,
		source: 'banner' | 'dialog'
	): Promise<void> {
		const result = await controller.confirmOptBackIn(source);
		if (result.ok) {
			surfaceSession.announce(state.text.ui('announce.saved'));
		}
	};

	/** A click inside the options, by what it landed on (`true` when it was theirs). */
	// oxlint-disable-next-line complexity -- One delegated handler for every control in the options.
	const panelClick = function panelClick(
		state: SurfaceState,
		event: Event,
		source: 'banner' | 'dialog'
	): boolean {
		const target = event.target as Element | null;
		const control = target?.closest<HTMLElement>('[data-testid]');
		const testId = control?.getAttribute('data-testid') ?? '';
		const bound = control?.getAttribute(CONTROL);
		if (
			control &&
			bound &&
			(testId.startsWith('consent-banner-category-switch-') ||
				testId.startsWith('consent-banner-vendor-switch-'))
		) {
			toggle(
				state,
				bound,
				control.getAttribute('aria-checked') !== 'true',
				source
			);
			return true;
		}
		if (control && testId.startsWith('consent-banner-vendor-trigger-')) {
			const category = control
				.closest('[data-category]')
				?.getAttribute('data-category');
			if (category) {
				if (openVendors.has(category)) {
					openVendors.delete(category);
				} else {
					openVendors.add(category);
					revealing = category;
				}
				refresh();
			}
			return true;
		}
		const option = control?.getAttribute('data-right-option');
		if (control && (option === 'protect' || option === 'allow')) {
			const prefix = 'consent-banner-right-option-';
			const key = testId.slice(prefix.length, -`-${option}`.length);
			pressRight(state, key, option, source);
			return true;
		}
		if (testId === 'consent-banner-confirm-cancel') {
			controller.cancelOptBackIn();
			return true;
		}
		if (testId === 'consent-banner-confirm-allow') {
			void confirmOptBackIn(state, source);
			return true;
		}
		// A pointer shortcut like a label's; the switch stays the only
		// keyboard and focus target (CAT-10).
		const row = target?.closest<HTMLElement>('[data-row-toggle]');
		if (row && !target?.closest('a, button, input')) {
			const selection = document.getSelection();
			const sw = row.querySelector(`[role="switch"][${CONTROL}]`);
			const id = sw?.getAttribute(CONTROL);
			if (sw && id && (!selection || selection.isCollapsed)) {
				toggle(state, id, sw.getAttribute('aria-checked') !== 'true', source);
			}
			return true;
		}
		return false;
	};

	/** A click on the banner: Close, Done, the notice's action, a footer button, then the options. */
	const bannerClick = function bannerClick(
		state: SurfaceState,
		event: Event
	): void {
		const clicked = event.target as Element;
		const model = lastModel;
		// A prompt whose choice is in flight takes no input (PERM-05).
		if (hold || !model) {
			return;
		}
		const asSettings = isReopened(state);
		if (
			clicked.closest('[data-testid="consent-banner-settings-close"]') ||
			clicked.closest('[data-testid="consent-banner-done-button"]')
		) {
			host.closeSettings();
			return;
		}
		if (clicked.closest('[data-testid="consent-banner-close"]')) {
			closeNow(state);
			return;
		}
		if (clicked.closest('[data-testid="consent-banner-right-link-opt-out"]')) {
			// The notice's action opens the rights in place; the settings
			// link's records its press as Customize does.
			if (model.session.noticeAction?.kind === 'settings') {
				act(state, 'customize', 'first', false);
			} else {
				expand(event);
			}
			return;
		}
		const action = clicked
			.closest('[data-action]')
			?.getAttribute('data-action');
		if (action && action !== 'right') {
			const layer =
				asSettings || (optionsOpen(model, state) && model.variant !== 'notice')
					? 'settings'
					: 'first';
			act(state, action as SurfaceAction, layer, asSettings);
			return;
		}
		if (panelClick(state, event, asSettings ? 'dialog' : 'banner')) {
			refresh();
		}
	};

	/**
	 * A click by what was clicked, through the action set of the state it
	 * was rendered from: the banner's, or a control by its kind on the
	 * required links.
	 */
	const onBannerClick = (event: Event): void => {
		const { state } = rendered;
		const clicked = event.target as Element | null;
		if (!(state && clicked)) {
			return;
		}
		bannerClick(state, event);
	};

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
		if (sheetsFailed.has(key)) {
			return true;
		}
		if (sheetsReady.has(key)) {
			if (present()) {
				return true;
			}
			// ClientRouter view transitions can replace `<head>` and drop injected sheets.
			sheetsReady.delete(key);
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
					if (present()) {
						sheetsReady.add(key);
					} else {
						sheetsFailed.add(key);
					}
				} catch {
					// An unstyled consent prompt beats a hidden one.
					sheetsFailed.add(key);
				}
				sheetsLoading.delete(key);
				if (!disposed) {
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
		spot: Element | null
	): Element {
		let status = document.querySelector(PAGE_STATUS_SELECTOR);
		if (!status) {
			status = build(renderPageStatus(model));
			if (spot) {
				spot.after(status);
			} else {
				document.body.append(status);
			}
		}
		if (!pageRegion) {
			pageRegion = attachLiveRegion(status as HTMLElement);
		}
		return status;
	};

	/** After a recorded choice: announce it on the page and move focus (BNR-06). */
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
		releaseFades?.();
		releaseFades = null;
		cancelReveal?.();
		cancelReveal = null;
		cancelPanelFocus?.();
		cancelPanelFocus = null;
		cancelPendingOpen();
		const focusWasInside = Boolean(root?.contains(document.activeElement));
		root = drop(root, onBannerClick);
		phase = 'hidden';
		panelReady = false;
		openVendors.clear();
		confirmations.clear();
		// The prompt is gone: the next banner starts from the surface session.
		if (hold) {
			clearTimeout(hold.timer);
			hold = null;
		}
		if (surfaceSession.getState().expanded) {
			surfaceSession.collapse();
		}
		settleCommit(focusWasInside);
	};

	/** Moves focus into the expanded panel once rendered, matching input modality. */
	const focusPanel = function focusPanel(
		element: HTMLElement,
		modality: FocusModality
	): void {
		cancelPanelFocus?.();
		cancelPanelFocus = focusExpandedPanel({
			container: () =>
				element.querySelector<HTMLElement>(
					'[data-testid="consent-banner-body"]'
				),
			fallback: () =>
				element.querySelector<HTMLElement>(
					'[data-testid="consent-banner-card"]'
				),
			isCancelled: () => disposed,
			modality,
		});
	};

	/** Brings a rights row's question into view in the scroll body (RIGHT-07, LAY-05), unless the surface moved on (PERM-16). */
	const revealConfirm = function revealConfirm(confirm: HTMLElement): void {
		const { token } = surfaceSession.getState();
		cancelReveal?.();
		cancelReveal = scheduleReveal(() => revealInScrollBody(confirm), {
			isCurrent: () => surfaceSession.isCurrent(token),
		});
	};

	/** Focus, reveal and fades once the prompt is patched, as React's effects run them. */
	// oxlint-disable-next-line complexity -- The prompt's effects, in React's order.
	const afterRender = function afterRender(
		element: HTMLElement,
		model: SessionPromptModel,
		state: SurfaceState,
		asSettings: boolean
	): void {
		const expanded = expandedNow(model, state);
		const showsOptions = asSettings || optionsOpen(model, state);
		const source = asSettings ? 'dialog' : 'banner';
		// Customize waited for the options to render folded: open them now,
		// from the folded panel (React's layout effect).
		if (pendingOpen && panelReady && !hold) {
			cancelPendingOpen();
			const folded = element.querySelector<HTMLElement>(
				'[data-testid="consent-banner-expand-panel"]'
			);
			// Reading the height computes the folded style, so the browser
			// has something to animate from.
			void folded?.offsetHeight;
			// The rows' rules arrived with them, so the browser has just
			// started to fade them out. End those transitions: the panel
			// opens from folded. Only transitions; a site's own animation
			// may never end.
			for (const arriving of folded?.getAnimations?.({ subtree: true }) ?? []) {
				if (
					typeof CSSTransition !== 'undefined' &&
					arriving instanceof CSSTransition
				) {
					arriving.finish();
				}
			}
			// After this render: opening renders again.
			queueMicrotask(() => {
				if (!disposed && phase === 'shown' && !hold) {
					openOptions();
				}
			});
		}
		if ((expanded || asSettings) && panelReady && pendingPanelFocus) {
			const modality = pendingPanelFocus;
			pendingPanelFocus = null;
			focusPanel(element, modality);
		}
		if (!expanded && wasExpanded && pendingExpandFocus) {
			pendingExpandFocus = false;
			element
				.querySelector<HTMLElement>(
					'[data-testid="consent-banner-customize-button"], [data-testid="consent-banner-right-link-opt-out"]'
				)
				?.focus({ preventScroll: true });
		}
		wasExpanded = expanded;
		if (panelReady) {
			// Each rights row's confirmation: Cancel takes focus as it opens,
			// Allow as it closes from inside, and a nudge shakes it.
			for (const right of sessionPanelOf(state, source).rights) {
				const testIds = sessionRightTestIds(right);
				const memory = confirmations.get(right.key) ?? {
					nudges: 0,
					wasOpen: false,
				};
				confirmations.set(
					right.key,
					followConfirmation(
						element,
						testIds,
						{ nudges: right.nudges, open: right.confirming },
						memory,
						revealConfirm
					)
				);
			}
			// Bring an opened vendor table into view without scrolling its
			// trigger out (LAY-05), unless the surface moved on (PERM-16).
			const category = revealing;
			if (category && openVendors.has(category)) {
				revealing = null;
				const { token } = surfaceSession.getState();
				cancelReveal?.();
				cancelReveal = scheduleReveal(
					() => {
						const trigger = element.querySelector(
							`[data-testid="consent-banner-vendor-trigger-${category}"]`
						);
						const panel = document.getElementById(
							`${ids.prefix}-vendors-${category}`
						);
						if (trigger && panel) {
							revealDisclosure(trigger, panel);
						}
					},
					{ isCurrent: () => surfaceSession.isCurrent(token) }
				);
			}
		}
		// Scroll-edge fades (LAY-08) on whichever scroll area shows.
		const area = element.querySelector<HTMLElement>(
			'[data-testid="consent-banner-body"]'
		);
		if (showsOptions && panelReady && area) {
			releaseFades ??= attachScrollFades(area);
		} else {
			releaseFades?.();
			releaseFades = null;
		}
	};

	/** Whether the options' rules are in the page. */
	const panelSheetsPresent = (): boolean =>
		document.querySelector('style[data-inth-styles="inth-dialog"]') !== null &&
		document.querySelector('style[data-inth-styles="inth-expand"]') !== null;

	/**
	 * The options' rules load ahead of Customize, at idle while the prompt
	 * shows and on intent (React warms its options chunk the same way), so
	 * the options open from their folded state at once and a collapsed
	 * Banner opens with its rows.
	 */
	let warmed = false;
	let cancelIdle: (() => void) | null = null;
	const intentRoots = new WeakSet<HTMLElement>();
	const warmPanel = function warmPanel(): void {
		if (warmed || disposed) {
			return;
		}
		warmed = true;
		ensureSheets('panel', panelSheetsPresent, loadPanelSheets);
	};
	const warmAtIdle = function warmAtIdle(): void {
		if (cancelIdle || warmed) {
			return;
		}
		if (typeof window.requestIdleCallback === 'function') {
			const handle = window.requestIdleCallback(warmPanel, { timeout: 4000 });
			cancelIdle = () => window.cancelIdleCallback(handle);
		} else {
			const handle = window.setTimeout(warmPanel, 2000);
			cancelIdle = () => window.clearTimeout(handle);
		}
	};
	const onIntent = (event: Event): void => {
		if (
			(event.target as Element | null)?.closest?.(
				'[data-testid="consent-banner-customize-button"], [data-testid="consent-banner-right-link-opt-out"]'
			)
		) {
			warmPanel();
		}
	};

	/** The prompt on the layout in force, patched in place or inserted after the spot. */
	const showPrompt = function showPrompt(
		model: SessionPromptModel,
		state: SurfaceState,
		spot: Element | null,
		asSettings: boolean
	): void {
		const layout = layoutOf(model);
		const expanded = expandedNow(model, state);
		const open = asSettings || optionsOpen(model, state);
		const source = asSettings ? 'dialog' : 'banner';
		const injectStyles =
			options.inlineStyles !== false &&
			model.noStyle !== true &&
			Object.keys(model.classNames.surface).length > 0;
		if (open) {
			panelWanted = true;
		}
		// The rows' sheets load once the rows are wanted (Customize, reopened
		// settings, or a side Drawer from the start); the rows render only with
		// them, never unfolded before they apply.
		const panelStyled =
			!injectStyles ||
			(panelWanted &&
				ensureSheets('panel', panelSheetsPresent, loadPanelSheets));
		if (injectStyles) {
			warmAtIdle();
		}
		const withPanel = panelWanted && panelStyled;
		const tree = renderPrompt(model, {
			expanded,
			frozen: hold !== null,
			ids,
			lateEntry,
			layout,
			panel: withPanel
				? renderSessionPanel(viewEnv(model), state, {
						idPrefix: ids.prefix,
						isOpen: (category) => openVendors.has(category),
						source,
					})
				: null,
			reopened: asSettings,
			status: announcementText(surfaceSession.getState().announcement),
		});
		if (root) {
			ensurePageStatus(model, spot);
			patchElement(root, tree);
		} else {
			root = build(tree);
			root.addEventListener('click', onBannerClick);
			ensurePageStatus(model, spot).after(root);
		}
		if (!intentRoots.has(root)) {
			intentRoots.add(root);
			root.addEventListener('pointerover', onIntent);
			root.addEventListener('focusin', onIntent);
		}
		root.hidden = false;
		root.setAttribute('data-inth-visible', 'true');
		panelReady = withPanel;
		cleanups.push(controller.bind('surface', root));
		bindAll(root);
		syncBlocking(root, layout.blocking);
		afterRender(root, model, state, asSettings);
	};

	/**
	 * Showing the choices in place loads the wording formatter; folding or
	 * closing reopened settings without Save drops the draft (§3.4).
	 */
	const syncChoices = function syncChoices(
		model: SessionPromptModel | null,
		shows: boolean,
		state: SurfaceState,
		asSettings: boolean
	): void {
		const choicesShown =
			shows && model !== null && (asSettings || optionsOpen(model, state));
		if (choicesShown && !choicesWereShown) {
			controller.settingsOpened();
		} else if (!choicesShown && choicesWereShown) {
			controller.closeSettings(NO_HOST);
		}
		choicesWereShown = choicesShown;
	};

	/**
	 * A hold belongs to the banner its choice was made on: one that shows
	 * again after it left, another policy's banner that replaced it, or
	 * reopened settings opening over a first-layer hold starts clean.
	 */
	const checkHold = function checkHold(
		state: SurfaceState,
		reopened: boolean
	): void {
		if (!hold) {
			return;
		}
		if (
			(reopened && !hold.reopened) ||
			(state.banner !== null && state.banner.policy !== hold.policy)
		) {
			dropped.add(hold.token);
			clearTimeout(hold.timer);
			hold = null;
			committed = null;
		}
	};

	// Astro replaces the fallback without firing another page-load event.
	// Watch only the island's parent until the server markup arrives.
	const waitForDeferredPrompt = (): void => {
		const pending = document.querySelector('[data-inth-prompt-pending]');
		if (!pending?.parentNode) {
			return;
		}
		const live = [
			ROOT_SELECTOR,
			PAGE_STATUS_SELECTOR,
			`[${SESSION_CSS_ATTRIBUTE}]`,
		]
			.filter((selector) => document.querySelector(selector))
			.join(',');
		const observer = new MutationObserver((records) => {
			if (pending.isConnected) {
				return;
			}
			// Settings may already be open. Keep the live controls and their
			// announcement region instead of adding a second, stale banner.
			for (const { addedNodes } of records) {
				for (const node of addedNodes) {
					if (live && node instanceof Element && node.matches(live)) {
						node.remove();
					}
				}
			}
			refresh();
		});
		observer.observe(pending.parentNode, { childList: true });
		cleanups.push(() => observer.disconnect());
	};

	// oxlint-disable-next-line complexity -- The phase follows React's prompt surface step for step.
	const renderSurfaces = function renderSurfaces(state: SurfaceState): void {
		const spot = document.querySelector(`[${SESSION_PROMPT_SLOT_ATTRIBUTE}]`);
		const reopened = isReopened(state);
		const spotData = readSpot(spot);
		const { props } = spotData;
		let { classNames } = spotData;
		if (spot === null && reopened) {
			classNames = ensureFallbackClassNames() ?? classNames;
		}
		const fallbackPending =
			spot === null && reopened && fallbackClassNames === null;
		const colorScheme =
			options.colorScheme === 'none' ? null : options.colorScheme;
		syncPolicyAppearanceStyle(
			document,
			props.noStyle
				? ''
				: generatePolicyAppearanceCSS(state.appearance, colorScheme),
			surfaceOptions.nonce
		);
		const resolvedTheme = mergePolicyAppearanceTheme(
			effectiveTheme(),
			state.appearance
		);
		const model = resolveSessionPromptModel({
			branding: surfaceOptions.branding(),
			classNames,
			hostname: window.location.hostname,
			options:
				resolvedTheme === options.theme
					? options
					: { ...options, theme: resolvedTheme },
			props,
			reopened,
			sessionLegalLinks: session.view?.legalLinks,
			state,
		});
		lastModel = model;
		root = adopt(root, ROOT_SELECTOR, onBannerClick);
		if (root && phase === 'hidden') {
			phase = 'shown';
		}
		checkHold(state, reopened);
		if (reopened && !wasReopened) {
			settingsOpener = deepActiveElement(document);
			panelWanted = true;
			pendingPanelFocus = readFocusModality();
			if (surfaceSession.getState().expanded) {
				surfaceSession.collapse();
			}
		}
		const closedReopened = !reopened && wasReopened;
		const closedOpener = closedReopened ? settingsOpener : null;
		if (closedReopened) {
			settingsOpener = null;
		}
		const focusWasInsideBeforeClose =
			closedReopened && Boolean(root?.contains(deepActiveElement(document)));
		const injectStyles =
			options.inlineStyles !== false &&
			props.noStyle !== true &&
			Object.keys(classNames.surface).length > 0;
		const injectBrandingStyles =
			options.inlineStyles !== false &&
			props.noStyle === true &&
			model?.tag !== null &&
			model?.tag !== undefined;
		const dialog = surfaceOptions.dialogOpen();
		const suppressed = surfaceOptions.suppressBanner?.() === true;
		// Under a session the banner shows from the first time a first layer
		// is due until it is answered, and again whenever preferences settings
		// are reopened in it (§4.3). It gives way only to an IAB dialog.
		const wantsShow =
			model !== null &&
			!fallbackPending &&
			!dialog &&
			!suppressed &&
			((model.session.banner && spot !== null) || reopened) &&
			(!injectStyles ||
				root !== null ||
				ensureSheets(
					model.presentation,
					() => containerSheetsPresent(model.presentation),
					() => loadContainerSheets(model.presentation)
				)) &&
			(!injectBrandingStyles ||
				ensureSheets('branding', brandingSheetsPresent, loadBrandingSheets));
		if (model && layoutOf(model).flow === 'all-in-one') {
			panelWanted = true;
			pendingExpandFocus = false;
			if (surfaceSession.getState().expanded) {
				surfaceSession.collapse();
			}
		}
		// A pending open ends with the prompt: one that left, gave way to the
		// dialog or now shows its options from the start opens nothing later.
		if (
			!(wantsShow && model && layoutOf(model).flow !== 'all-in-one') ||
			hold
		) {
			cancelPendingOpen();
		}
		const asSettings = asSettingsNow(state);
		syncChoices(model, wantsShow, state, asSettings);
		if (wantsShow && model) {
			if (phase === 'hidden') {
				lateEntry = isLateEntry();
			}
			phase = 'shown';
			// A choice in flight renders as it stood at the press.
			showPrompt(
				hold?.model ?? model,
				hold?.state ?? state,
				spot,
				hold?.reopened ?? reopened
			);
		} else {
			// The prompt has no exit animation: it goes as soon as it is
			// answered or reopened settings close.
			removeRoot();
		}
		if (closedReopened) {
			const active = deepActiveElement(document);
			const lost =
				active === null ||
				active === document.body ||
				focusWasInsideBeforeClose ||
				Boolean(root?.contains(active));
			if (lost && committed === null) {
				if (wantsShow && root) {
					root
						.querySelector<HTMLElement>('[data-testid="consent-banner-card"]')
						?.focus({ preventScroll: true });
				} else {
					restoreFocus({ fallbacks: RETURN_TARGETS, opener: closedOpener });
				}
			}
		}
		if (!spot) {
			waitForDeferredPrompt();
		}
		wasReopened = reopened;
	};

	const syncTriggers = function syncTriggers(state: SurfaceState): void {
		const { settings } = state.persistent;
		const hasConsentUI =
			state.envelope !== null &&
			(state.envelope.firstLayer !== 'none' ||
				state.envelope.controls.length > 0);
		for (const trigger of document.querySelectorAll<HTMLElement>(
			TRIGGER_SELECTOR
		)) {
			trigger.hidden = !hasConsentUI;
			if (
				hasConsentUI &&
				trigger.getAttribute('data-inth-dialog') !== 'iab' &&
				!isIconOnlyTrigger(trigger)
			) {
				// The settings link's words, from the pack (`settingsLink.label`).
				setPackLabel(
					trigger,
					'ConsentBannerTrigger',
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

	/**
	 * The kernel's surface follows the envelope's banner: open while a first
	 * layer waits for an answer, none once it is answered. The prompt's
	 * in-place options and Escape run on the kernel's surface session, which
	 * only expands a banner the kernel shows; a contract-1 rule (an opt-out
	 * region's, say) must not decide that (React's `ConsentSessionProvider`).
	 */
	let lastBannerOpen: boolean | undefined;
	const followBanner = function followBanner(): void {
		if (disposed || surfaceOptions.suppressBanner?.() === true) {
			return;
		}
		const snap = kernel.getSnapshot();
		const open =
			controller.getState().banner !== null &&
			(snap.policyPending || snap.firstLayer !== 'none');
		const surface = snap.activeUI ?? 'none';
		if (open === lastBannerOpen) {
			return;
		}
		lastBannerOpen = open;
		if (open && surface === 'none') {
			showConsentSurface(kernel, 'banner');
		} else if (!open && surface === 'banner') {
			showConsentSurface(kernel, 'none');
		}
	};

	let syncing = false;
	let syncAgain = false;
	const sync = function sync(): void {
		if (disposed) {
			return;
		}
		if (syncing) {
			// Binding can make the session publish: render once more after.
			syncAgain = true;
			return;
		}
		syncing = true;
		try {
			followBanner();
			const state = controller.getState();
			const key = [
				state,
				surfaceOptions.branding(),
				surfaceOptions.dialogOpen(),
				surfaceOptions.reopened?.() === true,
				surfaceOptions.suppressBanner?.() === true,
				phone,
				sheetsReady.size,
				sheetsFailed.size,
				fallbackClassNames,
				surfaceSession.getState(),
				hold,
			];
			if (
				key.every((value, index) => value === rendered.key[index]) &&
				(root === null || root.isConnected)
			) {
				return;
			}
			release();
			rendered = { key, state };
			renderSurfaces(state);
			syncTriggers(state);
			syncPrivacyChoicesLinks(
				state,
				isIabPolicy(kernel.getSnapshot()) ? 'iab' : 'preferences',
				controller,
				cleanups,
				options.legalLinks?.privacyPolicy?.href
			);
		} finally {
			syncing = false;
		}
		if (syncAgain) {
			syncAgain = false;
			sync();
		}
	};

	// Escape folds the choices, never the banner (PERM-03, PERM-15).
	// oxlint-disable-next-line complexity -- React's Escape, step for step.
	const onKeyDown = (event: KeyboardEvent): void => {
		const model = lastModel;
		if (
			phase !== 'shown' ||
			!model ||
			// A prompt whose choice is in flight takes no input.
			hold ||
			event.key !== 'Escape' ||
			event.defaultPrevented
		) {
			return;
		}
		const { blocking } = layoutOf(model);
		const shell = root?.querySelector('[data-testid="consent-banner-shell"]');
		const focusInside = Boolean(shell?.contains(document.activeElement));
		// Customize is still waiting for its options: Escape takes it back.
		if (pendingOpen && (blocking || focusInside)) {
			cancelPendingOpen();
			event.preventDefault();
			return;
		}
		// The rights row's open confirmation closes first, as contract 1's
		// does (PERM-15). The lift stays unconfirmed.
		if (controller.getState().confirm && (blocking || focusInside)) {
			controller.cancelOptBackIn();
			event.preventDefault();
			return;
		}
		// Reopened settings close: back to the first layer while a choice is
		// still owed, else away.
		if (isReopened(rendered.state) && (blocking || focusInside)) {
			host.closeSettings();
			event.preventDefault();
			return;
		}
		const wasOpen = surfaceSession.getState().expanded;
		if (wasOpen) {
			pendingExpandFocus = true;
		}
		const outcome = surfaceSession.escape({ blocking, focusInside });
		if (outcome === 'ignore') {
			if (wasOpen) {
				pendingExpandFocus = false;
			}
			return;
		}
		event.preventDefault();
		if (outcome !== 'collapse' && wasOpen) {
			pendingExpandFocus = false;
		}
	};
	document.addEventListener('keydown', onKeyDown);

	// A `<PrivacyChoicesLink />` named after a right presses it, as the
	// persistent link does. Capture runs before the page's delegated
	// `data-inth-action` listener, which would open the dialog instead, and
	// leaves the click to it when the envelope has no such right.
	const onPrivacyChoicesClick = (event: Event): void => {
		const target = event.target as Element | null;
		const notice = target?.closest<HTMLElement>(
			`[${PRIVACY_CHOICES_NOTICE_ATTRIBUTE}],[${NOTICE_AT_COLLECTION_LINK_ATTRIBUTE}]`
		);
		const noticeId = notice?.getAttribute(CONTROL);
		if (noticeId && !event.defaultPrevented) {
			void rendered.state?.persistent.actions.press(noticeId);
			return;
		}
		const link = target?.closest<HTMLElement>(
			`[${PRIVACY_CHOICES_LINK_ATTRIBUTE}][${PRIVACY_CHOICES_RIGHT_ATTRIBUTE}]`
		);
		const id = link?.getAttribute(PRIVACY_CHOICES_RIGHT_ATTRIBUTE);
		if (!id || event.defaultPrevented) {
			return;
		}
		// The page's own listeners still see the click; the delegated banner
		// actions skip it because it is handled (`attach-banner-actions.ts`).
		if (pressPersistentRight(rendered.state, host, id)) {
			event.preventDefault();
		}
	};
	document.addEventListener('click', onPrivacyChoicesClick, true);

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
	const adoptOptOutConfirmation = (): void => {
		if (
			disposed ||
			!isOptOutConfirmationOpen(kernel) ||
			surfaceOptions.suppressBanner?.() === true ||
			document.querySelector(OPT_OUT_CONFIRMATION_HOST_SELECTOR) !== null ||
			document.querySelector(`[${SESSION_PROMPT_SLOT_ATTRIBUTE}]`) === null
		) {
			return;
		}
		showConsentSurface(kernel, 'dialog');
	};
	const unsubscribeOptOutConfirmation = subscribeOptOutConfirmation(
		kernel,
		adoptOptOutConfirmation
	);
	const unsubscribe = controller.subscribe(sync);
	const unsubscribeSurface = surfaceSession.subscribe(sync);
	// A kernel that settles its own surface later is followed too.
	const unsubscribeKernel = kernel.subscribe(sync);
	adoptOptOutConfirmation();
	sync();
	// A tap on the server-rendered banner before this ran replays once the
	// session's envelope has arrived, on the envelope it was made on.
	let stopTaps: () => void = () => undefined;
	let tapsReplayed = false;
	const tryReplayTaps = (): void => {
		if (tapsReplayed || disposed || controller.getState().envelope === null) {
			return;
		}
		tapsReplayed = true;
		stopTaps = replayEarlyTaps(controller, inPlaceHost);
	};
	tryReplayTaps();
	const unsubscribeTaps = tapsReplayed
		? () => undefined
		: controller.subscribe(() => {
				tryReplayTaps();
				if (tapsReplayed) {
					unsubscribeTaps();
				}
			});

	const legacy: SessionSurfaces['legacy'] = {
		async press(kind) {
			const state = controller.getState();
			const control = state.envelope?.controls.find((c) => c.kind === kind);
			if (!control) {
				return false;
			}
			const result = await legacyActions(state, control).press(control.id);
			return result.ok;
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
			unsubscribeTaps();
			stopTaps();
			unsubscribeOptOutConfirmation();
			unsubscribe();
			unsubscribeSurface();
			unsubscribeKernel();
			document.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('click', onPrivacyChoicesClick, true);
			media?.removeEventListener('change', onMedia);
			release();
			unblock();
			releaseFades?.();
			cancelReveal?.();
			cancelPendingOpen();
			cancelPanelFocus?.();
			cancelPanelFocus = null;
			cancelIdle?.();
			if (hold) {
				clearTimeout(hold.timer);
			}
			root?.removeEventListener('pointerover', onIntent);
			root?.removeEventListener('focusin', onIntent);
			root = drop(root, onBannerClick);
			removePolicyAppearanceStyle(document);
			pageRegion?.();
			controller.dispose();
		},
		host,
		legacy,
		pressRight: (control) =>
			pressPersistentRight(rendered.state, host, control),
		refresh,
		sync,
	};
};
