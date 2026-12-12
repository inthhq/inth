/**
 * The consent prompt: a Card, Banner, Pill or Drawer that shows the same
 * content, copy and decisions in every container, rendered from the
 * policies session's envelope. The entry modules beside this file
 * (`card.tsx`, `strip.tsx`, `pill.tsx`, `drawer.tsx`) pass the stylesheets
 * and class names of one container each.
 */
import type { ResolvedConsentLayout } from '@inth/sdk/engine';
import { wakeKernelSession } from '@inth/sdk/iab-support';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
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
} from '@inth/sdk/ui/primitives/surface';
import type {
	FocusModality,
	LiveRegion,
} from '@inth/sdk/ui/primitives/surface';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import type {
	SurfaceController,
	SurfaceHost,
} from '@inth/sdk/ui/utils/envelope-controller';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import {
	panelClose,
	panelNoticeAction,
} from '@inth/sdk/ui/utils/envelope-primitives';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import {
	CARD_LINKS,
	NO_SURFACE_HOST,
	OPEN_WAIT_MS,
} from '@inth/sdk/ui/utils/surface-parts';
import type { JSX } from '@solidjs/web';
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	Match,
	onSettled,
	Show,
	Switch,
} from 'solid-js';
import type { Accessor, Component } from 'solid-js';

import { ConsentContext, useConsentContext } from '../../context';
import { toSessionSource } from '../../context/consent-tracking-context';
import { LocalThemeContext } from '../../context/theme-context';
import { useBranding, useModel } from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import type { SessionSurface } from '../../runtime/session-surface';
import type { SolidConsentContext } from '../../runtime/solid-consent-context.model';
import { useSessionRefs } from '../../session/element-refs';
import { bannerText } from '../../session/links';
import type { MergedSlotProps } from '../../utils/merge-slot-props';
import { CloseIcon } from '../icons/close-icon';
import { ChoiceButton } from '../parts/choice-button';
import { InlineLegalLinks } from '../parts/inline-legal-links';
import type { InlineLegalLinksProps } from '../parts/inline-legal-links';
import { usePhoneLayout } from '../parts/use-phone-layout';
import { useSurfaceSession } from '../parts/use-surface-session';
import { ConsentTag } from '../tag';
import {
	DEFAULT_BANNER_MODELS,
	matchesSessionModels,
} from './models-match.model';
import { PANEL_SHEETS, PromptPanel } from './panel';
import { PromptCloseButton } from './prompt-close-button';
import type { PromptSurfaceProps } from './prompt.model';
import { removeStaticBanner } from './static-banner-handoff';
import { PromptActionRow, PromptNoticeButton } from './surface-actions';
import { SurfaceStyles } from './surface-styles';
import { useLateEntry } from './use-late-entry';

/**
 * The longest a choice keeps the prompt held and out of reach while core
 * answers. Core answers at once unless it has to refresh or send earlier
 * acts first; past this the banner takes input again. The value of
 * `@inth/react` and `@inth/vue`.
 */
const CHOICE_LIMIT_MS = 5000;

/** Where focus goes after a choice, as in `@inth/react`. */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

/** What opens the options: focus returns to it when Escape folds them. */
const EXPAND_CONTROL =
	'[data-testid="consent-banner-customize-button"], [data-testid="consent-banner-right-link-opt-out"]';

/** The prompt as it stood when a choice was pressed. */
interface Choice {
	envelope: SessionSurface | null;
	expanded: boolean;
	/** Made in reopened settings: the prompt keeps showing them until it goes. */
	reopened: boolean;
}

type SlotKey = Parameters<typeof useSlotProps>[0];

/** The attributes of one `components` part of the prompt, over its stock class. */
const usePart = function usePart(
	key: SlotKey,
	baseClass: () => JSX.ClassValue,
	noStyle: () => boolean | undefined
): Accessor<MergedSlotProps> {
	return useSlotProps(key, () => ({
		baseClass: baseClass(),
		noStyle: noStyle(),
	}));
};

/** Whether focus is nowhere a visitor put it: the page's body, or lost. */
const focusLost = function focusLost(root: HTMLElement | undefined): boolean {
	const active = deepActiveElement(document);
	return (
		active === null ||
		active === document.body ||
		Boolean(root?.contains(active))
	);
};

// oxlint-disable-next-line max-lines-per-function, complexity -- One component owns the prompt's lifecycle, focus and keys so they stay in step.
const SurfaceContent: Component<PromptSurfaceProps> = (props) => {
	const context = useConsentContext();
	const { kernel, snapshot } = context;
	// The controller decides what shows.
	const live = context.sessionSurface;
	const model = useModel();
	const branding = useBranding();
	const { session, state } = useSurfaceSession();
	const phone = usePhoneLayout();
	const refs = useSessionRefs();
	const id = createUniqueId().replace(/[^\w-]/gu, '');
	const ids = {
		description: `inth-banner-${id}-description`,
		panel: `inth-banner-${id}-panel`,
		prefix: `inth-banner-${id}`,
		title: `inth-banner-${id}-title`,
	};

	let root: HTMLDivElement | undefined;
	let shell: HTMLDivElement | undefined;
	let card: HTMLElement | undefined;
	let folded: HTMLDivElement | undefined;
	let scrollElement: HTMLDivElement | undefined;
	let regionElement: HTMLDivElement | undefined;
	let region: LiveRegion | null = null;
	// Set while rendering, by the scroll area's `ref`.
	const [scrollArea, setScrollArea] = createSignal<HTMLDivElement | null>(
		null,
		{ ownedWrite: true }
	);

	/** A choice was made here: announce and return focus as the prompt leaves. */
	let committed: string | null = null;
	/**
	 * The hold of the press `committed` speaks for, until core has answered
	 * it. A press core refuses takes back only its own announcement; one
	 * still unanswered announces nothing, however the prompt came to leave.
	 */
	let committedBy: Choice | null = null;
	/** The button a choice was pressed with, to focus again if core refuses it. */
	let pressedWith: HTMLElement | null = null;
	/** Customize was pressed before its options rendered: they open once they have. */
	let pendingOpen = false;
	/** Opens them anyway once the wait is over, so the press is answered. */
	let openDeadline: ReturnType<typeof setTimeout> | undefined;
	let pendingPanelFocus: FocusModality | null = null;
	/** Folding the options returns focus to Customize once it renders again. */
	let pendingExpandFocus = false;
	/** The hold of the last press core recorded: its announcement may run. */
	const [recordedBy, setRecordedBy] = createSignal<Choice | null>(null);
	const [pressed, setPressed] = createSignal<Choice | null>(null);
	const [panelWanted, setPanelWanted] = createSignal(false);
	// Cleared as the options leave, which is while their owner is disposed.
	const [panelReady, setPanelReady] = createSignal(false, {
		ownedWrite: true,
	});

	const liveBanner = createMemo(() => live()?.banner ?? null);
	// The banner is the only consent UI. An opener (the Privacy Choices
	// link, the trigger, a ConsentGate, `useSetActiveUI()('dialog')`) asks
	// for the session's settings, the kernel's `dialog` surface, and the
	// banner answers it: it shows in its own container with the choices
	// open, whether or not a first layer is still owed.
	const reopened = createMemo(
		() =>
			(live()?.settings ?? null) !== null && snapshot().activeUI === 'dialog'
	);
	const modelMatches = createMemo(() =>
		matchesSessionModels(
			props.models ?? DEFAULT_BANNER_MODELS,
			snapshot(),
			model()
		)
	);
	// The banner shows from the first time a first layer is due until it is
	// answered, and again whenever settings are asked for.
	// `showPrompt={false}` leaves the first layer to a headless prompt.
	const wantsShow = createMemo(
		() =>
			live() !== null &&
			modelMatches() &&
			((liveBanner() !== null &&
				(snapshot().activeUI ?? 'none') !== 'dialog' &&
				(props.showPrompt ?? true)) ||
				reopened())
	);

	// A choice made here freezes the prompt as it stood when it was pressed:
	// recording it changes the envelope and folds the options a moment
	// before the banner is answered, and the prompt must not redraw itself
	// on its way out. A hold belongs to the banner its choice was made on:
	// one that left, another policy's banner, a replaced session, or
	// settings opened over a first-layer hold start clean. A hold that ended
	// stays ended, whatever shows next: the memo keeps the press it ended,
	// rather than an effect clearing `pressed`, which would re-run what
	// reads it a flush later.
	const pressHold = createMemo<{ ended: Choice | null; made: Choice | null }>(
		(previous) => {
			const ended = previous?.ended ?? null;
			const made = pressed();
			if (made === null || made === ended) {
				return { ended, made: null };
			}
			const current = live();
			const banner = liveBanner();
			const replaced =
				made.envelope !== null &&
				(made.envelope.controller !== current?.controller ||
					(banner !== null && made.envelope.banner?.policy !== banner.policy));
			const holds = wantsShow() && !(reopened() && !made.reopened) && !replaced;
			return holds ? { ended: null, made } : { ended: made, made: null };
		}
	);
	const choice = createMemo(() => pressHold().made);
	// A hold has a limit, so a banner never stays out of reach: an answer
	// that takes this long has hung.
	createEffect(
		() => choice(),
		(made) => {
			if (!made) {
				return;
			}
			const timer = setTimeout(() => {
				setPressed((current) => (current === made ? null : current));
			}, CHOICE_LIMIT_MS);
			return () => clearTimeout(timer);
		}
	);

	const envelope = createMemo<SessionSurface | null>(() => {
		const current = live();
		const made = choice();
		return current && made?.envelope?.controller === current.controller
			? made.envelope
			: current;
	});
	const shownBanner = createMemo(() => envelope()?.banner ?? null);
	// A held prompt keeps the layout it showed with, too: an answered first
	// layer resolves another (a notice never blocks; what follows it may).
	const layout = createMemo<ResolvedConsentLayout>(() => {
		const held = envelope();
		const container =
			held !== live() && held?.layout ? held.layout : props.container;
		return phone() ? container.phone : container.desktop;
	});
	const variant = createMemo(() =>
		(shownBanner()?.view.envelope ?? envelope()?.envelope)?.firstLayer ===
		'notice'
			? 'notice'
			: 'choice'
	);
	const notice = () => variant() === 'notice';
	// What the banner draws: settings while reopened, and through the hold
	// of a choice made in them.
	const asSettings = createMemo(() => choice()?.reopened ?? reopened());
	// The prompt takes no input while its choice is in flight.
	const frozen = createMemo(() => choice() !== null);
	const lateEntry = useLateEntry(wantsShow);
	// This banner takes the place of the static one a build put in
	// `index.html`. The static banner and its stylesheets leave once this
	// one is in the page, before the browser paints again, so a visitor
	// sees one banner throughout.
	createEffect(
		() => wantsShow(),
		(shows) => {
			if (shows) {
				removeStaticBanner();
			}
		}
	);

	const allInOne = createMemo(() => layout().flow === 'all-in-one');
	const bar = createMemo(
		() => layout().type === 'banner' || layout().type === 'pill'
	);
	// Recording a choice folds the options in the surface session a moment
	// before the banner is answered, so a choice made here keeps how they
	// stood when it was pressed.
	const expanded = createMemo(
		() =>
			!allInOne() && (choice()?.expanded ?? (state().expanded || reopened()))
	);
	const barCollapsed = createMemo(() => bar() && !expanded());
	const blocking = createMemo(() => layout().blocking && wantsShow());
	const optionsOpen = createMemo(() => allInOne() || expanded());
	const wantPanel = createMemo(() => panelWanted() || optionsOpen());
	const mayOpen = createMemo(
		() => wantsShow() && !allInOne() && choice() === null
	);

	const sessionClose = createMemo(() => {
		const current = envelope();
		return current ? panelClose(current) : null;
	});
	const sessionNotice = createMemo(() => {
		const current = envelope();
		return current ? panelNoticeAction(current) : null;
	});
	// The pack's first-layer title and body, nothing else.
	const titleText = createMemo(() => {
		const current = envelope();
		return current ? bannerText(current, 'title') : null;
	});
	const bodyText = createMemo(() => {
		const current = envelope();
		return current ? bannerText(current, 'body') : null;
	});
	// Reopened, the banner reads as settings: the pack's settings title and
	// intro. US settings with a locked right show no intro.
	const settingsEU = createMemo(
		() => envelope()?.settings?.orderedActions.includes('save') === true
	);
	const rightLocked = createMemo(() => {
		const current = envelope();
		return (
			current?.rightEntries.some(
				({ control }) =>
					control.disabled === true && current.text.noteOf(control) !== null
			) ?? false
		);
	});
	const shownTitle = () =>
		asSettings()
			? envelope()?.slots['dialog.title']
			: (titleText()?.content ?? '');
	const shownDescription = () => {
		if (asSettings()) {
			return !settingsEU() && rightLocked()
				? undefined
				: envelope()?.slots['dialog.intro'];
		}
		return bodyText()?.content ?? '';
	};
	// A blocking dialog reads its body as its description when it opens; an
	// empty body leaves the dialog with its name alone.
	const describedBy = () =>
		layout().blocking && (shownDescription() ?? '').trim() !== ''
			? ids.description
			: undefined;
	// The first layer's notice text is what delivers its notice. It is
	// always the pack's.
	const carries = createMemo(
		() => !asSettings() && Boolean(shownBanner()?.body)
	);
	const links = () =>
		props.legalLinks === undefined ? CARD_LINKS : props.legalLinks;
	const barLinks = () =>
		links()?.filter((key) => key === 'privacyPolicy') ?? null;
	const hasTag = () => branding() !== 'none';
	const cx = (name: string | undefined) => (props.noStyle ? undefined : name);

	// The prompt binds as the surface for the render check.
	const bindSurface = refs.bind(() => 'surface');
	const bindFirstLayer = refs.carrier(() =>
		carries() ? 'firstLayer' : undefined
	);

	const noStyle = () => props.noStyle;
	const rootSlot = usePart(
		() => 'banner.root',
		() => [surfaceStyles.root, props.presentation.root],
		noStyle
	);
	const overlaySlot = usePart(
		() => 'banner.overlay',
		() => surfaceStyles.scrim,
		noStyle
	);
	const shellSlot = usePart(
		() => 'banner.cardShell',
		() => [surfaceStyles.shell, props.presentation.shell],
		noStyle
	);
	const cardSlot = usePart(
		() => 'banner.card',
		() => [surfaceStyles.card, props.presentation.card],
		noStyle
	);
	const headerSlot = usePart(
		() => 'banner.header',
		() => [surfaceStyles.head, props.presentation.head],
		noStyle
	);
	const titleSlot = usePart(
		() => 'banner.title',
		() => surfaceStyles.title,
		noStyle
	);
	const barTitleSlot = usePart(
		() => 'banner.title',
		() => surfaceStyles.visuallyHidden,
		noStyle
	);
	const descriptionSlot = usePart(
		() => 'description.banner',
		() => surfaceStyles.description,
		noStyle
	);
	const barDescriptionSlot = usePart(
		() => 'description.banner',
		() => props.presentation.text,
		noStyle
	);
	const footerSlot = usePart(
		() => 'banner.footer',
		() => [surfaceStyles.footer, props.presentation.footer],
		noStyle
	);
	const barFooterSlot = usePart(
		() => 'banner.footer',
		() => props.presentation.actions,
		noStyle
	);
	const expandSlot = usePart(
		() => 'banner.expand',
		() => expandStyles.panel,
		noStyle
	);
	const allInOneSlot = usePart(
		() => 'banner.expand',
		() => props.presentation.body,
		noStyle
	);

	// The page's status region outlives the prompt, so the outcome of a
	// choice is read after the prompt leaves.
	onSettled(() => {
		props.onPlaced?.();
		if (!regionElement) {
			return;
		}
		const attached = attachLiveRegion(regionElement);
		region = attached;
		return () => {
			attached();
			region = null;
		};
	});
	onSettled(() => () => clearTimeout(openDeadline));

	// While the first layer shows, the controller counts it as open.
	const bannerController = createMemo<SurfaceController | null>(() =>
		wantsShow() && !asSettings() ? (live()?.controller ?? null) : null
	);
	createEffect(
		() => bannerController(),
		(controller) => controller?.mountBanner()
	);

	// All-in-one has nothing to fold. An expansion left from the phone
	// Drawer would reopen when the viewport narrows again, and Escape would
	// spend a press folding it with no Customize to focus.
	createEffect(
		() => (allInOne() ? state().expanded : null),
		(stuck) => {
			if (stuck === null) {
				return;
			}
			pendingExpandFocus = false;
			if (stuck) {
				session.collapse();
			}
		}
	);

	// Choices shown in place are the session's settings. Showing them loads
	// the wording formatter; folding them without Save drops the draft.
	const settingsController = createMemo(() => envelope()?.controller ?? null);
	const choicesShown = createMemo(() => wantsShow() && optionsOpen());
	let choicesWereShown = false;
	createEffect(
		() => ({
			controller: settingsController(),
			shown: choicesShown(),
			shows: wantsShow(),
		}),
		({ controller, shown, shows }) => {
			if (!controller) {
				return;
			}
			if (shown) {
				controller.settingsOpened();
			} else if (choicesWereShown && shows) {
				controller.closeSettings(NO_SURFACE_HOST);
			}
			choicesWereShown = shown;
		}
	);

	// A session or a banner that was replaced says nothing for a press the
	// old one never answered here.
	let answeredBy: {
		controller: SurfaceController | undefined;
		policy: string | undefined;
	} | null = null;
	createEffect(
		() => ({ banner: liveBanner(), controller: live()?.controller }),
		({ banner, controller }) => {
			const last = answeredBy;
			const replaced =
				last !== null &&
				(last.controller !== controller ||
					(banner !== null && last.policy !== banner.policy));
			answeredBy = {
				controller,
				// No banner showing keeps the last one's, to tell the next apart.
				policy: banner === null ? last?.policy : banner.policy,
			};
			if (replaced && committedBy !== null) {
				committedBy = null;
				committed = null;
			}
		}
	);

	// A choice core refused gives focus back to the button that made it.
	createEffect(
		() => ({ held: frozen(), shows: wantsShow() }),
		({ held, shows }) => {
			const button = pressedWith;
			if (held || !button) {
				return;
			}
			pressedWith = null;
			if (!shows) {
				return;
			}
			// Focus went nowhere while the prompt was out of reach: the page's
			// body, or the host of the shadow root the prompt is in.
			const scope = root?.getRootNode();
			const active = deepActiveElement(document);
			const nowhere =
				active === null ||
				active === document.body ||
				(typeof ShadowRoot !== 'undefined' &&
					scope instanceof ShadowRoot &&
					active === scope.host);
			if (nowhere) {
				// The button, or the card when the refusal redrew it away.
				(button.isConnected ? button : card)?.focus({ preventScroll: true });
			}
		}
	);

	// After a choice: the outcome is announced in the page's status region,
	// and focus moves to "Your Privacy Choices".
	createEffect(
		() => ({ recorded: recordedBy(), shows: wantsShow() }),
		({ recorded, shows }) => {
			if (
				shows ||
				committed === null ||
				// Core has not answered the press yet (the prompt left for
				// another reason): it speaks once it is recorded.
				(committedBy !== null && committedBy !== recorded)
			) {
				return;
			}
			const message = committed;
			committed = null;
			committedBy = null;
			if (message) {
				region?.announce(message);
			}
			const active = document.activeElement;
			if (!active || active === document.body || root?.contains(active)) {
				restoreFocus({ fallbacks: RETURN_TARGETS });
			}
		}
	);

	// Blocking: the shell, card and tag together, is the modal boundary.
	// Focus moves to the card and stays in the shell.
	createEffect(
		() => blocking(),
		(blocks) => {
			if (!(blocks && root && shell)) {
				return;
			}
			const release = attachPageBlock(root);
			const untrap = attachTopLayerTrap(shell, {
				initialFocus: card ?? 'first-tabbable',
			});
			return () => {
				untrap();
				release();
			};
		}
	);

	const closeReopened = () => live()?.host.closeSettings();

	// Escape folds the options or closes a confirmation, never the prompt.
	// A prompt whose choice is in flight takes no input, this key included:
	// the listener is the document's, which `inert` on the prompt does not
	// reach.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || event.defaultPrevented || frozen()) {
			return;
		}
		const focusInside = Boolean(shell?.contains(document.activeElement));
		const reach = layout().blocking || focusInside;
		// Customize is still waiting for its options: Escape takes it back.
		if (pendingOpen && reach) {
			pendingOpen = false;
			clearTimeout(openDeadline);
			event.preventDefault();
			return;
		}
		// The rights row's open confirmation closes first. The lift stays
		// unconfirmed.
		const controller = envelope()?.controller;
		if (live()?.confirm && controller && reach) {
			controller.cancelOptBackIn();
			event.preventDefault();
			return;
		}
		// Reopened settings close: back to the first layer while a choice is
		// still owed, else away.
		if (reopened() && reach) {
			closeReopened();
			event.preventDefault();
			return;
		}
		const outcome = session.escape({
			blocking: layout().blocking,
			focusInside,
		});
		if (outcome === 'ignore') {
			return;
		}
		event.preventDefault();
		if (outcome === 'collapse') {
			pendingExpandFocus = true;
		}
	};
	createEffect(
		() => wantsShow(),
		(shows) => {
			if (!shows) {
				return;
			}
			document.addEventListener('keydown', onKeyDown);
			return () => document.removeEventListener('keydown', onKeyDown);
		}
	);

	// Closed without a choice, settings give focus back: to the first layer
	// if it is still owed, else to what opened them, or a Privacy Choices
	// link or trigger. A choice made in them returns focus as the prompt
	// goes instead. Opened, they take focus once rendered, matching the
	// input modality.
	let settingsOpener: Element | null = null;
	let wasReopened = false;
	createEffect(
		() => ({ isReopened: reopened(), shows: wantsShow() }),
		({ isReopened, shows }) => {
			if (isReopened && !wasReopened) {
				settingsOpener = deepActiveElement(document);
				pendingPanelFocus = readFocusModality();
			} else if (!isReopened && wasReopened) {
				const opener = settingsOpener;
				settingsOpener = null;
				if (focusLost(root) && committed === null) {
					if (shows) {
						card?.focus({ preventScroll: true });
					} else {
						restoreFocus({ fallbacks: RETURN_TARGETS, opener });
					}
				}
			}
			wasReopened = isReopened;
		}
	);

	// Keyboard activation focuses the first control; pointer activation
	// keeps focus on the panel container without a focus ring on a category.
	const panelFocusable = createMemo(
		() => wantsShow() && optionsOpen() && panelReady()
	);
	createEffect(
		() => ({ focusable: panelFocusable(), isReopened: reopened() }),
		({ focusable }) => {
			const modality = pendingPanelFocus;
			if (!(focusable && modality)) {
				return;
			}
			pendingPanelFocus = null;
			return focusExpandedPanel({
				container: () => scrollElement,
				fallback: () => card,
				modality,
			});
		}
	);

	createEffect(
		() => expanded(),
		(open) => {
			if (!open && pendingExpandFocus) {
				pendingExpandFocus = false;
				root
					?.querySelector<HTMLElement>(EXPAND_CONTROL)
					?.focus({ preventScroll: true });
			}
		}
	);

	// Scroll-edge fades on whichever scroll area shows.
	createEffect(
		() => (panelFocusable() ? scrollArea() : null),
		(area) => (area ? attachScrollFades(area) : undefined)
	);

	// A pending open ends with the prompt: one that left, gave way to
	// settings or now shows its options from the start opens nothing later.
	createEffect(
		() => mayOpen(),
		(may) => {
			if (!may) {
				pendingOpen = false;
				clearTimeout(openDeadline);
			}
		}
	);

	/** Opens the options and says so. */
	const open = () => {
		// Notice delivery can move the kernel's `activeUI` to `'none'` while
		// the notice banner stays on screen; restore `'banner'` so the
		// options open in place.
		if (liveBanner() && kernel.getSnapshot().activeUI === 'none') {
			kernel.set.activeUI('banner');
		}
		session.expand();
		session.announce(envelope()?.slots['announce.expanded'] ?? '');
	};
	const expand = (event?: Event) => {
		setPanelWanted(true);
		pendingPanelFocus = readFocusModality(event);
		// A collapsed Banner has no folded panel: opening it swaps its row
		// for the header and the options.
		if (panelReady() || barCollapsed()) {
			open();
			return;
		}
		// The options open once they have rendered folded, so the height
		// animates from the folded panel to the rows. A render that takes
		// longer than the wait opens anyway, so the press is answered.
		pendingOpen = true;
		clearTimeout(openDeadline);
		openDeadline = setTimeout(() => {
			if (pendingOpen) {
				pendingOpen = false;
				open();
			}
		}, OPEN_WAIT_MS);
	};
	const openFromFolded = () => {
		if (!pendingOpen) {
			return;
		}
		pendingOpen = false;
		clearTimeout(openDeadline);
		if (!mayOpen()) {
			return;
		}
		// The folded panel needs a computed style before it opens, or the
		// browser has nothing to animate from.
		// oxlint-disable-next-line no-unused-expressions -- Reading the height computes the style.
		folded?.offsetHeight;
		// Its rules arrived with its rows, so the browser has just started
		// to animate from the unstyled panel to the folded one. End those
		// transitions at once: the panel opens from folded. Only
		// transitions: an animation a site runs inside the options is its
		// own.
		for (const arriving of folded?.getAnimations?.({ subtree: true }) ?? []) {
			if (
				typeof CSSTransition !== 'undefined' &&
				arriving instanceof CSSTransition
			) {
				arriving.finish();
			}
		}
		open();
	};
	const onPanelReady = () => {
		setPanelReady(true);
		void wakeKernelSession(kernel);
		openFromFolded();
		return () => {
			setPanelReady(false);
		};
	};

	// Customize opens the session's settings in place.
	const inPlaceHost: SurfaceHost = {
		// The choice that closes the settings answers the banner, which
		// leaves as it is shown: nothing folds first.
		closeSettings: () => undefined,
		openSettings: () => {
			if (!allInOne()) {
				expand();
			}
		},
	};

	// A tap on the static banner made before the app started: the early-tap
	// script held it, and hid the banner on a choice. The live session
	// records it once this banner shows, at the time of the tap, so the
	// banner never shows again; a Customize tap opens the options in place.
	// A tap the session cannot take (another policy's banner) is dropped and
	// the banner shows. The replay claims the script's queue, so it runs
	// once, and never on the first paint's inert session.
	const replayController = createMemo<SurfaceController | null>(() => {
		const current = live();
		return wantsShow() && current && current.session === context.session()
			? current.controller
			: null;
	});
	let stopReplay: (() => void) | undefined;
	createEffect(
		() => replayController(),
		(controller) => {
			if (controller && !stopReplay) {
				stopReplay = replayEarlyTaps(controller, inPlaceHost);
			}
		}
	);
	onSettled(() => () => stopReplay?.());

	/** A choice was pressed: hold the prompt as it stands, and open nothing after it. */
	const hold = (): Choice => {
		pendingOpen = false;
		clearTimeout(openDeadline);
		const made: Choice = {
			envelope: envelope(),
			expanded: expanded(),
			reopened: reopened(),
		};
		setPressed(made);
		return made;
	};
	/**
	 * Holds the prompt as it stands from a press until core has answered it
	 * (`answer` resolves whether it was recorded). `said` is what the press
	 * announces once recorded (`''`: nothing).
	 */
	const heldUntil = (said: string, answer: () => Promise<boolean>) => {
		const made = hold();
		committed = said;
		committedBy = made;
		// The button itself, inside a shadow root too. A click that did not
		// focus its button (a pointer in Safari) has none to return to.
		const active = deepActiveElement(document);
		pressedWith =
			active instanceof HTMLElement && root?.contains(active) ? active : null;
		const settle = async () => {
			// Recorded, it ends the banner, which leaves as it is held. Refused
			// (the view changed under it) or failed, the banner stays, shows
			// what it has now and has nothing to announce.
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			}
			if (recorded) {
				// Answered: the prompt leaves on this press, so it says this
				// press's words, even if a later press is still in flight.
				committed = said;
				committedBy = made;
				setRecordedBy(made);
				return;
			}
			setPressed((current) => (current === made ? null : current));
			if (committedBy === made) {
				committedBy = null;
				committed = null;
			}
		};
		void settle();
	};
	const sessionAct = (action: SurfaceAction, layer: 'first' | 'settings') => {
		const current = envelope();
		if (!current) {
			return;
		}
		const base =
			layer === 'first'
				? (shownBanner()?.actions ?? current.actions)
				: current.actions;
		// Reopened settings record as settings did, and a choice closes them.
		const actions = base.as(
			toSessionSource(props.uiSource, reopened() ? 'dialog' : 'banner')
		);
		const host = reopened() ? (live()?.host ?? inPlaceHost) : inPlaceHost;
		if (action === 'customize') {
			actions.act(action, host);
			return;
		}
		let said = current.slots['announce.saved'];
		if (action === 'reject') {
			said = current.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		heldUntil(said, () => actions.acted(action, host));
	};
	// Close, only when the site's presentation asks for it. It ends the
	// prompt as the pack says closing does, with nothing to announce.
	const closeNow = () => {
		const actions = shownBanner()?.actions;
		if (actions) {
			heldUntil('', () => actions.closed());
		}
	};

	const actionRow = (layer: 'first' | 'settings', inBar: boolean) => (
		<PromptActionRow
			layer={layer}
			inBar={inBar}
			footer={
				layer === 'first'
					? (shownBanner()?.footer ?? null)
					: (envelope()?.settings ?? null)
			}
			allInOne={allInOne()}
			notice={notice()}
			expanded={expanded()}
			panelId={ids.panel}
			presentation={props.presentation}
			noStyle={props.noStyle}
			onAct={sessionAct}
		/>
	);
	// The notice's action, labelled from the pack.
	const noticeButton = (inBar: boolean) => (
		<Show when={optionsOpen() ? null : sessionNotice()}>
			{(action) => (
				<PromptNoticeButton
					action={action()}
					inBar={inBar}
					expanded={expanded()}
					panelId={ids.panel}
					noStyle={props.noStyle}
					onPress={(event) => {
						if (action().kind === 'settings') {
							sessionAct('customize', 'first');
						} else {
							expand(event);
						}
					}}
				/>
			)}
		</Show>
	);
	// The × in the container's top corner: after the text in the head, and
	// at the end of a collapsed Banner's row. Reopened settings can always
	// close without a choice.
	const closeButton = () => (
		<Show
			when={asSettings()}
			fallback={
				<Show when={sessionClose()}>
					{(close) => (
						<PromptCloseButton
							close={close()}
							noStyle={props.noStyle}
							onClose={closeNow}
						/>
					)}
				</Show>
			}
		>
			<button
				type="button"
				class={cx(surfaceStyles.close)}
				aria-label={envelope()?.slots['dialog.close']}
				data-testid="consent-banner-settings-close"
				onClick={closeReopened}
			>
				<CloseIcon />
			</button>
		</Show>
	);
	const scroll = () => (
		<div
			ref={(node) => {
				scrollElement = node;
				setScrollArea(node);
			}}
			class={cx(expandStyles.scroll)}
			tabindex="-1"
			data-testid="consent-banner-body"
		>
			<Show when={wantPanel()}>
				<PromptPanel
					idPrefix={ids.prefix}
					noStyle={props.noStyle}
					source={asSettings() ? 'dialog' : 'banner'}
					onReady={onPanelReady}
				/>
			</Show>
		</div>
	);
	const status = () => (
		<output
			class={cx(surfaceStyles.visuallyHidden)}
			aria-live="polite"
			aria-atomic="true"
			data-testid="consent-banner-status"
		>
			{announcementText(state().announcement)}
		</output>
	);
	const title = (slot: Accessor<MergedSlotProps>) => (
		<h2
			{...slot()}
			id={ids.title}
			data-testid="consent-banner-title"
			dir={asSettings() ? undefined : titleText()?.dir}
			lang={asSettings() ? undefined : titleText()?.lang}
		>
			{shownTitle()}
		</h2>
	);
	const description = (
		slot: Accessor<MergedSlotProps>,
		shownLinks: () => InlineLegalLinksProps['links']
	) => (
		<p
			ref={bindFirstLayer}
			{...slot()}
			id={ids.description}
			data-testid="consent-banner-description"
			data-inth-carrier={carries() ? 'firstLayer' : undefined}
			dir={asSettings() ? undefined : bodyText()?.dir}
			lang={asSettings() ? undefined : bodyText()?.lang}
		>
			{shownDescription()}
			<InlineLegalLinks
				links={shownLinks()}
				context="banner"
				testIdPrefix="consent-banner-legal-link"
			/>
		</p>
	);
	// The options: always there in an all-in-one Drawer, with the tag over
	// the scroll area; else folded until Customize opens them.
	const options = () => (
		<Show
			when={allInOne()}
			fallback={
				<div
					ref={(node) => {
						folded = node;
					}}
					{...expandSlot()}
					id={ids.panel}
					data-open={String(expanded())}
					inert={!expanded()}
					data-testid="consent-banner-expand-panel"
				>
					<div class={cx(expandStyles.inner)}>{scroll()}</div>
				</div>
			}
		>
			<div
				{...allInOneSlot()}
				data-testid="consent-banner-expand-panel"
			>
				{scroll()}
			</div>
		</Show>
	);
	const footer = () => (
		<div
			{...footerSlot()}
			data-testid="consent-banner-footer"
		>
			<Switch
				fallback={
					// A notice keeps its first layer's footer (OK) with its
					// options open; choices take the settings footer.
					<>
						{noticeButton(false)}
						{actionRow('first', false)}
					</>
				}
			>
				<Match when={asSettings() && !settingsEU()}>
					{/* US settings apply as they are pressed: Done only closes. */}
					<ChoiceButton
						action="custom-consent"
						performDefaultAction={false}
						isPrimary
						data-testid="consent-banner-done-button"
						onClick={closeReopened}
					>
						{envelope()?.slots['dialog.done']}
					</ChoiceButton>
				</Match>
				<Match when={asSettings() || (optionsOpen() && !notice())}>
					{actionRow('settings', false)}
				</Match>
			</Switch>
		</div>
	);
	const fullBody = () => (
		<>
			<div
				{...headerSlot()}
				data-testid="consent-banner-header"
			>
				{title(titleSlot)}
				{description(descriptionSlot, links)}
				{closeButton()}
			</div>
			{options()}
			{status()}
			{footer()}
		</>
	);
	// A collapsed Banner or Pill: one row of text, actions and Close.
	const barBody = () => (
		<>
			{title(barTitleSlot)}
			<div class={cx(props.presentation.row)}>
				{description(barDescriptionSlot, barLinks)}
				<div
					{...barFooterSlot()}
					data-testid="consent-banner-footer"
				>
					{noticeButton(true)}
					{actionRow('first', true)}
				</div>
				{closeButton()}
			</div>
			{status()}
		</>
	);
	const shellView = () => (
		<div
			ref={(node) => {
				shell = node;
			}}
			{...shellSlot()}
			role={layout().blocking ? 'dialog' : undefined}
			aria-modal={layout().blocking ? 'true' : undefined}
			aria-labelledby={layout().blocking ? ids.title : undefined}
			aria-describedby={describedBy()}
			data-testid="consent-banner-shell"
		>
			<Show when={hasTag()}>
				<ConsentTag class={props.presentation.tag} />
			</Show>
			<section
				ref={(node) => {
					card = node;
				}}
				{...cardSlot()}
				// Blocking moves the dialog role to the shell.
				role={layout().blocking ? undefined : 'region'}
				aria-labelledby={layout().blocking ? undefined : ids.title}
				tabindex="-1"
				data-testid="consent-banner-card"
			>
				<Show
					when={barCollapsed()}
					fallback={fullBody()}
				>
					{barBody()}
				</Show>
			</section>
		</div>
	);

	// The parts under the prompt read the state it renders: the held one
	// while a choice is in flight.
	const scoped: SolidConsentContext = { ...context, sessionSurface: envelope };

	return (
		<ConsentContext value={scoped}>
			<div
				ref={(node) => {
					regionElement = node;
				}}
				class={surfaceStyles.visuallyHidden}
				data-testid="consent-banner-announcement"
			/>
			<SurfaceStyles
				keepBranding
				sheets={props.sheets}
				noStyle={props.noStyle}
			/>
			{/* The options' sheets, once they show. Here rather than in the
			    scroll area, where a <style> would take the first row's
			    :first-child. */}
			<Show when={wantsShow() && envelope() && wantPanel()}>
				<SurfaceStyles
					sheets={PANEL_SHEETS}
					noStyle={props.noStyle}
				/>
			</Show>
			<Show when={wantsShow() ? envelope() : null}>
				{(current) => (
					<div
						ref={(node) => {
							root = node;
							bindSurface(node);
						}}
						{...rootSlot()}
						// The early-tap script records this with each tap, so a tap
						// replays only on the envelope it was made on. The static
						// banner carries its policy's hash here instead, which the
						// replay also accepts.
						data-prompt={shownBanner()?.view.envelope.hash}
						// The container the project config chose, as placed on a desktop.
						data-container={current().layout?.desktop.placement}
						data-placement={layout().placement}
						data-flow={layout().flow}
						data-edge-style={layout().edgeStyle}
						data-blocking={layout().blocking ? 'true' : undefined}
						// The envelope offers Close: the text leaves room for its ×.
						data-close={sessionClose() || asSettings() ? 'true' : undefined}
						data-expanded={expanded() ? 'true' : undefined}
						data-reopened={asSettings() ? 'true' : undefined}
						data-state="open"
						data-variant={variant()}
						data-animation={props.disableAnimation ? 'off' : undefined}
						data-entry={
							lateEntry() && !props.disableAnimation ? 'late' : 'immediate'
						}
						data-testid="consent-banner-root"
						{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
						// The surface is in the session's language.
						dir={current().text.dir}
						lang={current().text.language}
						inert={frozen()}
					>
						<Show when={layout().blocking}>
							<div
								{...overlaySlot()}
								aria-hidden="true"
								data-testid="consent-banner-overlay"
							/>
						</Show>
						{shellView()}
					</div>
				)}
			</Show>
		</ConsentContext>
	);
};

/**
 * The consent prompt for one container. The session's draft backs the
 * category switches, so Save records exactly what the options show.
 *
 * It needs an `InthProvider` above it.
 *
 * @internal
 */
export const PromptSurface: Component<PromptSurfaceProps> = (props) => (
	// The stock buttons read `noStyle` from here.
	<LocalThemeContext
		value={() => ({
			disableAnimation: props.disableAnimation,
			noStyle: props.noStyle,
		})}
	>
		<SurfaceContent {...props} />
	</LocalThemeContext>
);
