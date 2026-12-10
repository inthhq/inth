<script
	lang="ts"
	module
>
	import { importChunk } from '@inth/sdk/runtime/import-chunk';

	import type PanelComponent from './panel.svelte';

	let pendingPanel: Promise<typeof PanelComponent> | null = null;

	/**
	 * The options, loaded when Customize first opens them, or at once in a
	 * side Drawer, which shows them from the start. One import shared by
	 * every prompt; a failed import is forgotten, so the next try repeats it.
	 */
	const loadPanel = function loadPanel(): Promise<typeof PanelComponent> {
		pendingPanel ??= (async () => {
			try {
				return await importChunk(
					() => import('./panel.svelte'),
					(module) =>
						typeof module.default === 'function' ? module.default : undefined
				);
			} catch (error) {
				pendingPanel = null;
				throw error;
			}
		})();
		return pendingPanel;
	};

	/** Start loading the options; a failure waits for the next try. */
	const preloadPanel = async function preloadPanel(): Promise<void> {
		try {
			await loadPanel();
		} catch {
			// The next warm or Customize retries the import.
		}
	};

	/** Where focus goes after a choice (BNR-06, ARCH-03). */
	const RETURN_TARGETS = [
		'[data-testid="privacy-choices-link"]',
		'[data-testid="consent-dialog-trigger"]',
	];

	/** Move focus to "Your Privacy Choices", or leave it where it is. */
	const focusReturnTarget = function focusReturnTarget(
		opener: Element | null = null
	): (() => void) | undefined {
		if (restoreFocus({ fallbacks: RETURN_TARGETS, opener })) {
			return undefined;
		}
		// A sibling trigger that hides while settings are open may re-mount
		// via `use:portal` later in the same flush or next frame.
		const timer = setTimeout(() => {
			const current = deepActiveElement(document);
			if (
				current === null ||
				current === document.body ||
				current === document.documentElement
			) {
				restoreFocus({ fallbacks: RETURN_TARGETS, opener });
			}
		}, 0);
		return () => clearTimeout(timer);
	};

	/**
	 * How long Customize waits for its options to render folded before it
	 * opens without them.
	 */
	const OPEN_WAIT_MS = 200;

	/**
	 * The longest a session choice keeps the prompt held and out of reach
	 * while core answers.
	 */
	const CHOICE_LIMIT_MS = 5000;

	/** The settings actions the open choices' footer renders. */
	const SESSION_OPTION_ACTIONS: ReadonlySet<string> = new Set([
		'reject',
		'accept',
		'save',
		'dismiss',
	]);
</script>

<script lang="ts">
	/**
	 * The consent prompt: a Card, Banner or Drawer driven exclusively by the
	 * policies session envelope controller.
	 */
	import type {
		LegalLinks as LegalLinksType,
		PresentationAction,
		ResolvedConsentPresentation,
	} from '@inth/sdk/engine';
	import {
		isStaticBannerShownInDom,
		removeStaticBannerFromDom,
	} from '@inth/sdk/runtime/deferred-boot';
	import {
		EARLY_TAP_STYLE_ID,
		SURFACE_ROOT_ATTRIBUTE,
	} from '@inth/sdk/runtime/page-globals';
	import { EARLY_CONSENT_TAP_SCRIPT } from '@inth/sdk/surface-actions';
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
	import barStyles from '@inth/sdk/ui/styles/components/consent-banner';
	import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
	import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import pillStyles from '@inth/sdk/ui/styles/components/consent-pill';
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { resolveBrandingTag } from '@inth/sdk/ui/utils';
	import type {
		SurfaceHost,
		SurfaceState,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
	import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
	import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
	import { onMount, untrack } from 'svelte';

	import { isFirstPaintSession } from '../../first-paint-session';
	import {
		getConsentContext,
		isSessionIAB,
	} from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import { getSessionSurface, sessionControl } from '../../session-binding';
	import { registerDialogWarmer, warmDialog } from '../../warm-dialog';
	import ConsentButton from '../action-button.svelte';
	import BrandMark from '../icons/brand-mark.svelte';
	import InlineLegalLinks from '../inline-legal-links.svelte';
	import Icon from '../parts/icon.svelte';
	import { cx, part } from '../parts/surface-parts.model';
	import { usePhoneLayout } from '../parts/use-phone-layout.svelte';
	import { useSurfaceSession } from '../parts/use-surface-session.svelte';
	import SurfaceStyles from '../surface-styles.svelte';
	import CloseButton from './close-button.svelte';
	import { presentationSheets } from './prompt-sheets.model';

	type Phase = 'hidden' | 'shown';

	/**
	 * A choice made here: the prompt as it stood when it was pressed, which
	 * it renders until it leaves or the choice is refused.
	 */
	interface Choice {
		readonly state: SurfaceState;
		readonly expanded: boolean;
		/** Made in reopened settings: the exit keeps showing them. */
		readonly reopened: boolean;
	}

	const CARD_LINKS: (keyof LegalLinksType)[] = [
		'privacyPolicy',
		'cookiePolicy',
	];

	let {
		container,
		noStyle = false,
		disableAnimation: localDisableAnimation,
		legalLinks,
		showPrompt = true,
		class: className,
	}: {
		container: NonNullable<ResolvedConsentPresentation['container']>;
		noStyle?: boolean;
		disableAnimation?: boolean;
		legalLinks?: (keyof LegalLinksType)[] | null;
		/** Show the first layer when a choice is owed. `false`: only when reopened. */
		showPrompt?: boolean;
		/** `ConsentBanner`'s `class`, merged into the root's `consentBanner` slot. */
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = useSurfaceSession();
	const envelopeSurface = getSessionSurface();
	const liveState = $derived(envelopeSurface?.state ?? null);
	const liveBanner = $derived(liveState?.banner ?? null);
	const snapshot = $derived(consent.snapshot);
	const activeUI = $derived(snapshot.activeUI ?? 'none');
	// The banner is the only consent UI. An opener (Privacy Choices link,
	// trigger, ConsentGate, `setActiveUI('dialog')`) asks for the session's
	// settings, the kernel's `dialog` surface, and the banner answers it: it
	// shows in its own container with the choices open, whether or not a
	// first layer is still owed.
	const reopened = $derived(
		liveState !== null &&
			liveState.settings !== null &&
			(liveState.settings.orderedActions.length > 0 ||
				liveState.rowViews.length > 0 ||
				liveState.rightEntries.length > 0) &&
			activeUI === 'dialog'
	);
	const closeSettingsHost = $derived(envelopeSurface?.host ?? null);
	const phoneLayout = usePhoneLayout();
	const uid = $props.id();
	const ids = {
		description: `inth-banner-${uid}-description`,
		panel: `inth-banner-${uid}-panel`,
		prefix: `inth-banner-${uid}`,
		title: `inth-banner-${uid}-title`,
	};

	// Keep what was shown while animating out.
	let heldState = $state.raw<SurfaceState | null>(
		untrack(() => (liveBanner ? liveState : null))
	);
	$effect.pre(() => {
		const live = liveState;
		if (live?.banner) {
			heldState = live;
		}
	});
	// A choice freezes the prompt as it stood when pressed so it never redraws on its way out.
	let choice = $state.raw<Choice | null>(null);
	const env = $derived.by((): SurfaceState | null => {
		if (!liveState) {
			return null;
		}
		if (choice) {
			return choice.state;
		}
		return !liveBanner && !reopened && heldState?.banner
			? heldState
			: liveState;
	});
	const shownBanner = $derived(env?.banner ?? null);
	const asSettings = $derived(choice?.reopened ?? reopened);

	const translations = $derived(consent.state.copy);
	const shownContainer = $derived(
		env !== liveState && env?.layout ? env.layout : container
	);
	const layout = $derived(
		phoneLayout.phone ? shownContainer.phone : shownContainer.desktop
	);
	const presentation: Readonly<Record<string, string>> = $derived.by(() => {
		switch (shownContainer.desktop.type) {
			case 'banner':
				return barStyles;
			case 'pill':
				return pillStyles;
			case 'drawer':
				return drawerStyles;
			default:
				return cardStyles;
		}
	});
	const sheets = $derived(presentationSheets(shownContainer.desktop.type));
	const shownEnvelope = $derived(shownBanner?.view.envelope ?? env?.envelope);
	const variant = $derived(
		shownEnvelope?.firstLayer === 'notice' ? 'notice' : 'choice'
	);
	const wantsShow = $derived(
		!isSessionIAB(snapshot) &&
			((liveBanner !== null && activeUI !== 'dialog' && showPrompt) || reopened)
	);
	const animationOff = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);

	let phase = $state<Phase>(untrack(() => (wantsShow ? 'shown' : 'hidden')));
	// Whether the banner showed after the page painted, decided each time it
	// shows, as React's `useLateEntry`. One that shows with the first paint
	// (server HTML, or a fast load) skips its entrance animation.
	let lateEntry = $state(false);
	let panelReady = $state(false);
	let Panel = $state<typeof PanelComponent | null>(null);

	let rootEl = $state<HTMLDivElement | null>(null);
	let shellEl = $state<HTMLDivElement | null>(null);
	let cardEl = $state<HTMLElement | null>(null);
	let panelEl = $state<HTMLDivElement | null>(null);
	let scrollEl = $state<HTMLDivElement | null>(null);
	let expandEl = $state<HTMLButtonElement | null>(null);
	let pageRegionEl = $state<HTMLDivElement | null>(null);
	let pageRegion: LiveRegion | null = null;
	let committed: string | null = null;
	let committedBy: Choice | null = null;
	let recordedBy = $state.raw<Choice | null>(null);
	let pressedWith: HTMLElement | null = null;
	let pendingPanelFocus: FocusModality | null = null;
	let pendingExpandFocus = false;
	let pendingOpen = false;
	let openDeadline: ReturnType<typeof setTimeout> | undefined;

	const allInOne = $derived(layout.flow === 'all-in-one');
	const bar = $derived(layout.type === 'banner' || layout.type === 'pill');
	let expandedState = $state(false);
	const liveExpanded = $derived(!allInOne && (expandedState || reopened));
	let heldExpanded = $state(untrack(() => liveExpanded));
	$effect.pre(() => {
		const now = liveExpanded;
		if (wantsShow) {
			heldExpanded = now;
			if (reopened) {
				expandedState = false;
			}
		} else {
			expandedState = false;
		}
	});
	const frozen = $derived(choice !== null && wantsShow);
	const expanded = $derived(
		!allInOne && (choice?.expanded ?? (wantsShow ? liveExpanded : heldExpanded))
	);
	const barCollapsed = $derived(bar && !expanded);
	const showing = $derived(phase !== 'hidden');
	const blocking = $derived(layout.blocking && phase === 'shown');
	const optionsOpen = $derived(allInOne || expanded);
	let panelWanted = $state(untrack(() => allInOne || reopened));
	const wantPanel = $derived(panelWanted || optionsOpen);
	const confirmOpen = $derived(Boolean(liveState?.confirm));
	const controller = $derived(envelopeSurface?.store.controller);

	// The prompt has no exit animation: it goes as soon as it is answered.
	$effect.pre(() => {
		const next: Phase = wantsShow ? 'shown' : 'hidden';
		untrack(() => {
			if (next !== phase) {
				if (next === 'shown') {
					lateEntry = isLateEntry() && !isStaticBannerShownInDom();
				}
				phase = next;
				if (next === 'hidden') {
					panelReady = false;
				}
			}
		});
	});

	$effect.pre(() => {
		const current = choice;
		const now = phase;
		const live = liveBanner;
		const isReopened = reopened;
		untrack(() => {
			if (
				current !== null &&
				(now === 'hidden' ||
					(isReopened && !current.reopened) ||
					(live !== null && current.state.banner?.policy !== live.policy))
			) {
				choice = null;
			}
			if (now === 'hidden' && live === null && heldState !== null) {
				heldState = null;
			}
		});
	});

	let answeredPolicy = untrack(() => liveBanner?.policy);
	$effect.pre(() => {
		const live = liveBanner;
		untrack(() => {
			if (live === null) {
				return;
			}
			if (live.policy !== answeredPolicy && committedBy !== null) {
				committedBy = null;
				committed = null;
			}
			answeredPolicy = live.policy;
		});
	});

	$effect(() => {
		if (!frozen) {
			return;
		}
		const made = untrack(() => choice);
		const timer = setTimeout(() => {
			if (choice === made) {
				choice = null;
			}
		}, CHOICE_LIMIT_MS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const held = frozen;
		const want = wantsShow;
		untrack(() => {
			const pressed = pressedWith;
			if (held || !pressed) {
				return;
			}
			pressedWith = null;
			if (!want) {
				return;
			}
			const scope = rootEl?.getRootNode();
			const active = deepActiveElement(document);
			const nowhere =
				active === null ||
				active === document.body ||
				(typeof ShadowRoot !== 'undefined' &&
					scope instanceof ShadowRoot &&
					active === scope.host);
			if (nowhere) {
				(pressed.isConnected ? pressed : cardEl)?.focus({
					preventScroll: true,
				});
			}
		});
	});

	$effect(() => {
		if (!allInOne) {
			return;
		}
		pendingExpandFocus = false;
		if (expandedState) {
			expandedState = false;
		}
	});

	$effect(() => {
		if (rootEl) {
			removeStaticBannerFromDom();
		}
	});

	const bannerShowing = $derived(phase === 'shown' && !asSettings);
	$effect(() => {
		const current = controller;
		if (bannerShowing && current) {
			return current.mountBanner();
		}
	});

	let choicesShown = false;
	$effect(() => {
		const now = wantsShow && optionsOpen;
		const want = wantsShow;
		const current = controller;
		untrack(() => {
			if (current && now) {
				current.settingsOpened();
			} else if (current && choicesShown && want) {
				current.closeSettings({
					closeSettings: () => undefined,
					openSettings: () => undefined,
				});
			}
			choicesShown = now;
		});
	});

	$effect(() => {
		const element = pageRegionEl;
		if (!element) {
			return;
		}
		const region = attachLiveRegion(element);
		pageRegion = region;
		return () => {
			region();
			pageRegion = null;
		};
	});

	$effect(() => {
		const root = rootEl;
		const shell = shellEl;
		if (!(blocking && root && shell)) {
			return;
		}
		const card = untrack(() => cardEl);
		const release = attachPageBlock(root);
		const untrap = attachTopLayerTrap(shell, {
			initialFocus: card ?? 'first-tabbable',
		});
		return () => {
			untrap();
			release();
		};
	});

	$effect(() => {
		const current = phase;
		const answered = recordedBy;
		let cancelFocus: (() => void) | undefined;
		untrack(() => {
			if (
				current === 'shown' ||
				committed === null ||
				(committedBy !== null && committedBy !== answered)
			) {
				return;
			}
			const message = committed;
			committed = null;
			committedBy = null;
			if (message) {
				pageRegion?.announce(message);
			}
			const active = document.activeElement;
			if (!active || active === document.body || rootEl?.contains(active)) {
				cancelFocus = focusReturnTarget();
			}
		});
		return () => cancelFocus?.();
	});

	$effect.pre(() => {
		if (phase !== 'shown' || frozen) {
			return;
		}
		const { session } = surface;
		const layoutBlocking = layout.blocking;
		const lifting = confirmOpen;
		const current = controller;
		const isReopened = reopened;
		const host = closeSettingsHost;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			const focusInside = Boolean(shellEl?.contains(document.activeElement));
			if (pendingOpen && (layoutBlocking || focusInside)) {
				pendingOpen = false;
				clearTimeout(openDeadline);
				event.preventDefault();
				return;
			}
			if (lifting && current && (layoutBlocking || focusInside)) {
				current.cancelOptBackIn();
				event.preventDefault();
				return;
			}
			// Reopened settings close, as the dialog did: back to the first
			// layer while a choice is still owed, else away.
			if (isReopened && (layoutBlocking || focusInside)) {
				host?.closeSettings();
				event.preventDefault();
				return;
			}
			if (expandedState && (layoutBlocking || focusInside)) {
				expandedState = false;
				pendingExpandFocus = true;
				event.preventDefault();
				return;
			}
			const outcome = session.escape({
				blocking: layoutBlocking,
				focusInside,
			});
			if (outcome === 'ignore') {
				return;
			}
			event.preventDefault();
			if (outcome === 'collapse') {
				expandedState = false;
				pendingExpandFocus = true;
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	let panelAttempt = $state(0);
	let panelFailed = false;
	const retryPanel = function retryPanel() {
		if (panelFailed) {
			panelFailed = false;
			panelAttempt += 1;
		}
	};
	$effect(() => {
		void reopened;
		if (phase === 'shown') {
			untrack(retryPanel);
		}
	});

	$effect(() => {
		if (phase !== 'shown' || allInOne) {
			return;
		}
		return registerDialogWarmer(() => {
			void preloadPanel();
			retryPanel();
		});
	});

	// Reopened settings capture the opener before any trigger hides and take
	// focus at their first control once rendered.
	let settingsOpener: Element | null = null;
	let preReopened = false;
	$effect.pre(() => {
		const isReopened = reopened;
		untrack(() => {
			if (isReopened && !preReopened) {
				settingsOpener = deepActiveElement(document);
				pendingPanelFocus = readFocusModality();
			}
			preReopened = isReopened;
		});
	});

	// Closed without a choice, reopened settings give focus back (FOC-03): to
	// the first layer if it is still owed, else to what opened them, or a
	// Privacy Choices link or trigger. A choice made in them returns focus as
	// the prompt goes instead.
	let wasReopened = false;
	$effect(() => {
		const isReopened = reopened;
		const want = wantsShow;
		let cancelFocus: (() => void) | undefined;
		untrack(() => {
			if (!isReopened && wasReopened) {
				const opener = settingsOpener;
				settingsOpener = null;
				const active = deepActiveElement(document);
				const lost =
					active === null ||
					active === document.body ||
					Boolean(rootEl?.contains(active));
				if (lost && committed === null) {
					if (want) {
						cardEl?.focus({ preventScroll: true });
					} else {
						cancelFocus = focusReturnTarget(opener);
					}
				}
			}
			wasReopened = isReopened;
		});
		return () => cancelFocus?.();
	});

	$effect(() => {
		void panelAttempt;
		if (!wantPanel || Panel) {
			return;
		}
		let active = true;
		const fill = async () => {
			try {
				const loaded = await loadPanel();
				if (active) {
					Panel = loaded;
				}
			} catch {
				if (active) {
					panelFailed = true;
				}
			}
		};
		void fill();
		return () => {
			active = false;
		};
	});

	$effect(() => {
		const area = scrollEl;
		const isReopened = reopened;
		const modality = pendingPanelFocus;
		if (!((expanded || isReopened) && panelReady && modality)) {
			return;
		}
		pendingPanelFocus = null;
		return focusExpandedPanel({
			container: () => area,
			fallback: () => untrack(() => cardEl),
			modality,
		});
	});

	$effect(() => {
		if (!expanded && pendingExpandFocus) {
			pendingExpandFocus = false;
			untrack(() => expandEl)?.focus({ preventScroll: true });
		}
	});

	$effect(() => {
		const area = scrollEl;
		if (!(area && optionsOpen && panelReady)) {
			return;
		}
		return attachScrollFades(area);
	});

	const onPanelReady = () => {
		panelReady = true;
	};

	const bannerText = (which: 'title' | 'body') =>
		shownBanner?.[which]?.text ??
		(which === 'title' ? env?.title : env?.description) ??
		'';
	const bannerLang = (which: 'title' | 'body') => {
		const shown = shownBanner?.[which];
		return shown && shown.lang !== env?.text.language ? shown.lang : undefined;
	};
	const langAttributes = (lang: string | undefined) =>
		lang ? { dir: getTextDirection(lang), lang } : {};
	const settingsEU = $derived(
		env?.settings?.orderedActions.includes('save') === true
	);
	const rightLocked = $derived(
		env?.rightEntries.some(
			({ control }) =>
				control.disabled === true && env.text.noteOf(control) !== null
		) === true
	);
	const titleText = $derived(
		asSettings && env ? env.slots['dialog.title'] : bannerText('title')
	);
	const bodyText = $derived.by(() => {
		if (asSettings && env) {
			return !settingsEU && rightLocked ? null : env.slots['dialog.intro'];
		}
		return bannerText('body');
	});
	// A blocking dialog reads its body as its description when it opens; an
	// empty body leaves the dialog with its name alone.
	const describedBy = $derived(
		layout.blocking && (bodyText ?? '').trim() !== ''
			? ids.description
			: undefined
	);
	const titleLang = $derived(asSettings ? undefined : bannerLang('title'));
	const bodyLang = $derived(asSettings ? undefined : bannerLang('body'));
	const bodyCarrier = $derived(
		!asSettings && shownBanner?.body ? 'firstLayer' : undefined
	);
	const notice = $derived(variant === 'notice');

	const sessionFooter = $derived.by(() => {
		if (asSettings) {
			return env?.settings ?? undefined;
		}
		if (optionsOpen && !notice) {
			return env?.settings ?? shownBanner?.footer;
		}
		return shownBanner?.footer;
	});
	const equalWeight = $derived(
		envelopeSurface && sessionFooter
			? envelopeSurface.parts.equalWeight(sessionFooter, theme.theme)
			: undefined
	);
	const controlOf = (action: SurfaceAction) => {
		const id = sessionFooter?.controls[action];
		return id === 'save' ? undefined : id;
	};
	const sessionLabel = (action: SurfaceAction) => {
		const id = controlOf(action);
		const entry =
			id === undefined
				? undefined
				: (shownEnvelope?.controls.find((c) => c.id === id) ??
					env?.envelope?.controls.find((c) => c.id === id));
		return entry && env ? env.text.label(entry) : (env?.labels[action] ?? '');
	};
	const sessionNotice = $derived(
		envelopeSurface && env ? envelopeSurface.parts.noticeAction(env) : null
	);
	const sessionClose = $derived(
		envelopeSurface && env ? envelopeSurface.parts.close(env) : null
	);

	const expandedText = $derived(env?.slots['announce.expanded'] ?? '');
	const open = function open() {
		// Notice delivery can transition `firstLayer` to `'none'` (and kernel
		// `activeUI` to `'none'`) while the notice banner stays on screen;
		// restore `'banner'` so the options expand in place.
		if (liveBanner && consent.kernel.getSnapshot().activeUI === 'none') {
			consent.kernel.set.activeUI('banner');
		}
		expandedState = true;
		surface.session.announce(expandedText);
	};
	const expand = function expand(event?: Event) {
		void preloadPanel();
		retryPanel();
		panelWanted = true;
		pendingPanelFocus = readFocusModality(event);
		if (panelReady || barCollapsed) {
			open();
			return;
		}
		pendingOpen = true;
		clearTimeout(openDeadline);
		openDeadline = setTimeout(() => {
			if (pendingOpen) {
				pendingOpen = false;
				open();
			}
		}, OPEN_WAIT_MS);
	};
	const mayOpen = $derived(wantsShow && !allInOne && choice === null);
	$effect(() => {
		if (!mayOpen) {
			pendingOpen = false;
			clearTimeout(openDeadline);
		}
	});
	$effect(() => () => clearTimeout(openDeadline));
	$effect(() => {
		const ready = panelReady;
		const may = mayOpen;
		untrack(() => {
			if (!(ready && pendingOpen)) {
				return;
			}
			pendingOpen = false;
			clearTimeout(openDeadline);
			if (!may) {
				return;
			}
			const folded = panelEl;
			void folded?.offsetHeight;
			for (const arriving of folded?.getAnimations?.({ subtree: true }) ?? []) {
				if (
					typeof CSSTransition !== 'undefined' &&
					arriving instanceof CSSTransition
				) {
					arriving.finish();
				}
			}
			open();
		});
	});
	const warm = function warm() {
		void preloadPanel();
		retryPanel();
		warmDialog();
	};

	const hold = function hold(state: SurfaceState): Choice {
		pendingOpen = false;
		clearTimeout(openDeadline);
		const made: Choice = { expanded, reopened, state };
		choice = made;
		return made;
	};

	const inPlaceHost: SurfaceHost = {
		closeSettings: () => undefined,
		openSettings: () => {
			if (!allInOne) {
				expand();
			}
		},
	};

	const closeReopened = function closeReopened() {
		closeSettingsHost?.closeSettings();
	};

	const heldUntil = function heldUntil(
		state: SurfaceState,
		said: string,
		answer: () => Promise<boolean>
	) {
		const made = hold(state);
		committed = said;
		committedBy = made;
		const pressed = deepActiveElement(document);
		pressedWith =
			pressed instanceof HTMLElement && rootEl?.contains(pressed)
				? pressed
				: null;
		const settle = async () => {
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			}
			if (recorded) {
				committed = said;
				committedBy = made;
				recordedBy = made;
				return;
			}
			if (choice === made) {
				choice = null;
			}
			if (committedBy === made) {
				committedBy = null;
				committed = null;
			}
		};
		void settle();
	};

	const sessionAct = function sessionAct(
		action: SurfaceAction,
		layer: 'first' | 'settings'
	) {
		if (!env) {
			return;
		}
		const onSettings =
			layer === 'settings' &&
			(action === 'save' || env.settings?.controls[action] !== undefined);
		const baseActions = onSettings
			? env.actions
			: (shownBanner?.actions ?? env.actions);
		// Reopened settings record as settings did, and a choice closes them.
		const actions =
			reopened || onSettings
				? baseActions.as(reopened ? 'dialog' : 'banner')
				: baseActions;
		const host =
			reopened && closeSettingsHost ? closeSettingsHost : inPlaceHost;
		if (action === 'customize') {
			actions.act(action, host);
			return;
		}
		let said = env.slots['announce.saved'];
		if (action === 'reject') {
			said = env.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		heldUntil(env, said, () => actions.acted(action, host));
	};

	const closeNow = function closeNow() {
		const actions = shownBanner?.actions;
		if (!(actions && env)) {
			return;
		}
		heldUntil(env, '', () => actions.closed());
	};

	const earlyTapMarkup = `<script data-inth-early-tap${
		theme.nonce ? ` nonce="${theme.nonce.replaceAll('"', '&quot;')}"` : ''
	}>${EARLY_CONSENT_TAP_SCRIPT}</${'script'}>`;

	// The early-tap script keeps taking banner taps until the live session
	// can record them: hydrated over first paint, the banner's session
	// answers every press `policy-pending`, so a tap there would be lost.
	let stopReplay: (() => void) | null = null;
	$effect(() => {
		// Reading the state reruns this once the live session attaches.
		void liveState;
		const sessionSurface = envelopeSurface;
		if (
			stopReplay ||
			!sessionSurface ||
			isFirstPaintSession(sessionSurface.store.session)
		) {
			return;
		}
		stopReplay = untrack(() =>
			replayEarlyTaps(sessionSurface.store.controller, inPlaceHost)
		);
	});
	onMount(() => () => {
		if (stopReplay) {
			stopReplay();
			return;
		}
		// Gone before the live session: show again what a tap hid.
		document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
	});

	let hostname = $state<string | undefined>(undefined);
	onMount(() => {
		({ hostname } = window.location);
	});
	// Only the Inth backend hides the tag (`branding: 'none'`).
	const tag = $derived(
		resolveBrandingTag({
			branding: consent.state.branding,
			hostname,
		})
	);

	const summaryGroups = $derived(
		(shownBanner?.footer.actionGroups ?? [])
			.map((group) =>
				group.filter(
					(action) =>
						action === 'reject' ||
						action === 'accept' ||
						action === 'dismiss' ||
						(action === 'customize' && !(notice || allInOne))
				)
			)
			.filter((group) => group.length > 0)
	);
	const links = $derived(legalLinks === undefined ? CARD_LINKS : legalLinks);
	const barLinks = $derived(
		links?.filter((key) => key === 'privacyPolicy') ?? null
	);
	const appearance = (
		key: 'reject' | 'accept' | 'customize' | 'dismiss' | 'save'
	) => ({
		...resolveActionAppearance(
			theme.theme,
			key,
			sessionFooter?.primaryActions.includes(key) ?? false
		),
		...equalWeight?.shared(key),
	});

	const rootPart = $derived(
		part(
			'consentBanner',
			theme.theme,
			[surfaceStyles.root, presentation.root],
			noStyle,
			className
		)
	);
	const overlayPart = $derived(
		part('consentBannerOverlay', theme.theme, surfaceStyles.scrim, noStyle)
	);
	const shellPart = $derived(
		part(
			undefined,
			theme.theme,
			[surfaceStyles.shell, presentation.shell],
			noStyle
		)
	);
	const cardPart = $derived(
		part(
			'consentBannerCard',
			theme.theme,
			[surfaceStyles.card, presentation.card],
			noStyle
		)
	);
	const headerPart = $derived(
		part(
			'consentBannerHeader',
			theme.theme,
			[surfaceStyles.head, presentation.head],
			noStyle
		)
	);
	const titlePart = $derived(
		part('consentBannerTitle', theme.theme, surfaceStyles.title, noStyle)
	);
	const barTitlePart = $derived(
		part(
			'consentBannerTitle',
			theme.theme,
			surfaceStyles.visuallyHidden,
			noStyle
		)
	);
	const barDescriptionPart = $derived(
		part('consentBannerDescription', theme.theme, presentation.text, noStyle)
	);
	const barActionsPart = $derived(
		part('consentBannerFooter', theme.theme, presentation.actions, noStyle)
	);
	const descriptionPart = $derived(
		part(
			'consentBannerDescription',
			theme.theme,
			surfaceStyles.description,
			noStyle
		)
	);
	const expandAllInOnePart = $derived(
		part('consentBannerExpand', theme.theme, presentation.body, noStyle)
	);
	const expandPanelPart = $derived(
		part('consentBannerExpand', theme.theme, expandStyles.panel, noStyle)
	);
	const footerPart = $derived(
		part(
			'consentBannerFooter',
			theme.theme,
			[surfaceStyles.footer, presentation.footer],
			noStyle
		)
	);
	const actionGroupPart = $derived(
		part(
			'consentBannerFooterSubGroup',
			theme.theme,
			[surfaceStyles.actionGroup, presentation.actionGroup],
			noStyle
		)
	);
	const rightLinkPart = $derived(
		part(
			'consentBannerRightLink',
			theme.theme,
			surfaceStyles.rightLink,
			noStyle
		)
	);

	const pressNotice = function pressNotice() {
		if (sessionNotice?.kind === 'settings') {
			sessionAct('customize', 'first');
			return;
		}
		expand();
	};
	const groupClass = (group: readonly string[]) =>
		[actionGroupPart.class, equalWeight?.groupClass(group)]
			.filter(Boolean)
			.join(' ') || undefined;
</script>

{#snippet noticeButton(inBar: boolean)}
	{@const control = sessionNotice?.control.id}
	<button
		bind:this={expandEl}
		type="button"
		class={rightLinkPart.class}
		style={rightLinkPart.style}
		aria-expanded={expanded}
		aria-controls={inBar ? undefined : ids.panel}
		data-action="customize"
		data-inth-control={control}
		data-testid="consent-banner-right-link-opt-out"
		use:sessionControl={{ control, surface: envelopeSurface }}
		onclick={pressNotice}
		onfocus={warm}
		onpointerenter={warm}
	>
		{#if sessionNotice?.label.lang}<span
				lang={sessionNotice.label.lang}
				dir={sessionNotice.label.dir}>{sessionNotice.label.text}</span
			>{:else}{sessionNotice?.label.text ?? ''}{/if}
	</button>
{/snippet}

{#snippet expandButton(inBar: boolean)}
	{#if notice}
		{@render noticeButton(inBar)}
	{:else}
		<ConsentButton
			onref={(element) => {
				expandEl = element;
			}}
			action="custom-consent"
			performDefaultAction={false}
			{...appearance('customize')}
			{noStyle}
			aria-expanded={expanded}
			aria-controls={inBar ? undefined : ids.panel}
			data-action="customize"
			data-testid="consent-banner-customize-button"
			envelopeControl={controlOf('customize')}
			onclick={() => sessionAct('customize', 'first')}
			onfocus={warm}
			onpointerenter={warm}
		>
			{sessionLabel('customize')}
		</ConsentButton>
	{/if}
{/snippet}

{#snippet sessionNoticeButton(inBar: boolean)}
	{#if sessionNotice && !optionsOpen}
		{@render noticeButton(inBar)}
	{/if}
{/snippet}

{#snippet refuseButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('reject')}
		{noStyle}
		data-action="reject"
		data-testid="consent-banner-reject-button"
		envelopeControl={controlOf('reject')}
		onclick={() =>
			sessionAct(
				'reject',
				asSettings || (optionsOpen && !notice) ? 'settings' : 'first'
			)}
	>
		{sessionLabel('reject')}
	</ConsentButton>
{/snippet}

{#snippet allowButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('accept')}
		{noStyle}
		data-action="accept"
		data-testid="consent-banner-accept-button"
		envelopeControl={controlOf('accept')}
		onclick={() =>
			sessionAct(
				'accept',
				asSettings || (optionsOpen && !notice) ? 'settings' : 'first'
			)}
	>
		{sessionLabel('accept')}
	</ConsentButton>
{/snippet}

{#snippet okButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('dismiss')}
		{noStyle}
		data-action="dismiss"
		data-testid="consent-banner-dismiss-button"
		envelopeControl={controlOf('dismiss')}
		onclick={() => sessionAct('dismiss', 'first')}
	>
		{sessionLabel('dismiss')}
	</ConsentButton>
{/snippet}

{#snippet saveButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('save')}
		themeKey="consentBannerSaveButton"
		{noStyle}
		data-action="save"
		data-testid="consent-banner-save-button"
		onclick={() => sessionAct('save', 'settings')}
	>
		{sessionLabel('save')}
	</ConsentButton>
{/snippet}

{#snippet doneButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...resolveActionAppearance(theme.theme, 'save', true)}
		{noStyle}
		data-testid="consent-banner-done-button"
		onclick={closeReopened}
	>
		{env?.slots['dialog.done'] ?? ''}
	</ConsentButton>
{/snippet}

{#snippet summaryButton(action: PresentationAction, inBar: boolean)}
	{#if action === 'reject'}
		{@render refuseButton()}
	{:else if action === 'accept'}
		{@render allowButton()}
	{:else if action === 'dismiss'}
		{@render okButton()}
	{:else}
		{@render expandButton(inBar)}
	{/if}
{/snippet}

{#snippet summaryRow(inBar: boolean)}
	{#each summaryGroups as group (group.join('-'))}
		{#if group.length > 1}
			<div
				class={groupClass(group)}
				style={actionGroupPart.style}
				data-testid="consent-banner-footer-sub-group"
			>
				{#each group as action (action)}
					{@render summaryButton(action, inBar)}
				{/each}
			</div>
		{:else}
			{#each group as action (action)}
				{@render summaryButton(action, inBar)}
			{/each}
		{/if}
	{/each}
{/snippet}

{#snippet sessionOptionsButton(action: string)}
	{#if action === 'reject'}
		{@render refuseButton()}
	{:else if action === 'accept'}
		{@render allowButton()}
	{:else if action === 'save'}
		{@render saveButton()}
	{:else if action === 'dismiss'}
		{@render okButton()}
	{/if}
{/snippet}

{#snippet sessionOptionsFooter()}
	{#each sessionFooter?.actionGroups ?? [] as group (group.join('-'))}
		{@const shown = group.filter((action) =>
			SESSION_OPTION_ACTIONS.has(action)
		)}
		{#if shown.length > 1}
			<div
				class={groupClass(group)}
				style={actionGroupPart.style}
				data-testid="consent-banner-footer-sub-group"
			>
				{#each shown as action (action)}
					{@render sessionOptionsButton(action)}
				{/each}
			</div>
		{:else}
			{#each shown as action (action)}
				{@render sessionOptionsButton(action)}
			{/each}
		{/if}
	{/each}
{/snippet}

{#snippet closeButton()}
	{#if asSettings && env}
		<button
			type="button"
			class={cx(noStyle, surfaceStyles.close)}
			aria-label={env.slots['dialog.close']}
			data-testid="consent-banner-settings-close"
			onclick={closeReopened}
		>
			<Icon
				name="close"
				size={16}
			/>
		</button>
	{:else if sessionClose && envelopeSurface}
		<CloseButton
			close={sessionClose}
			surface={envelopeSurface}
			{noStyle}
			onclose={closeNow}
		/>
	{/if}
{/snippet}

{#snippet consentTag()}
	{#if tag}
		<a
			class={[surfaceStyles.tag, presentation.tag].filter(Boolean).join(' ')}
			href={tag.href}
			target="_blank"
			rel="noreferrer"
		>
			<span>{translations.common.securedBy}</span>
			<BrandMark
				mark={tag.brand === 'inth' ? 'inth' : 'c15t'}
				class={surfaceStyles.tagMark}
			/>
			<span class={surfaceStyles.visuallyHidden}>
				{tag.brand === 'inth' ? 'Inth' : 'c15t'}
			</span>
		</a>
	{/if}
{/snippet}

{#snippet scrollArea()}
	<div
		bind:this={scrollEl}
		class={cx(noStyle, expandStyles.scroll)}
		tabindex="-1"
		data-testid="consent-banner-body"
	>
		{#if wantPanel && Panel}
			<Panel
				idPrefix={ids.prefix}
				sessionState={env ?? undefined}
				source={asSettings ? 'dialog' : 'banner'}
				{noStyle}
				onReady={onPanelReady}
			/>
		{/if}
	</div>
{/snippet}

{#snippet status()}
	<output
		class={cx(noStyle, surfaceStyles.visuallyHidden)}
		aria-live="polite"
		aria-atomic="true"
		data-testid="consent-banner-status"
	>
		{announcementText(surface.state.announcement)}
	</output>
{/snippet}

<div
	bind:this={pageRegionEl}
	class={surfaceStyles.visuallyHidden}
	data-testid="consent-banner-announcement"
></div>

{#if showing && env}
	{@html earlyTapMarkup}
	{#key sheets}
		<SurfaceStyles
			{sheets}
			{noStyle}
			keepBranding={tag !== null}
		/>
	{/key}
	<div
		bind:this={rootEl}
		class={rootPart.class}
		style={rootPart.style}
		data-container={shownContainer.desktop.placement}
		data-prompt={shownBanner?.view.envelope.hash}
		data-placement={layout.placement}
		data-flow={layout.flow}
		data-edge-style={layout.edgeStyle}
		data-blocking={layout.blocking ? 'true' : undefined}
		data-close={sessionClose || asSettings ? 'true' : undefined}
		data-expanded={expanded ? 'true' : undefined}
		data-reopened={asSettings ? 'true' : undefined}
		data-state="open"
		data-variant={variant}
		data-animation={animationOff ? 'off' : undefined}
		data-entry={lateEntry && !animationOff ? 'late' : 'immediate'}
		data-testid="consent-banner-root"
		{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
		dir={env.text.dir}
		lang={env.text.language}
		inert={frozen || undefined}
		use:sessionControl={{ control: 'surface', surface: envelopeSurface }}
	>
		{#if layout.blocking}
			<div
				class={overlayPart.class}
				style={overlayPart.style}
				aria-hidden="true"
				data-testid="consent-banner-overlay"
			></div>
		{/if}
		<div
			bind:this={shellEl}
			class={shellPart.class}
			style={shellPart.style}
			role={layout.blocking ? 'dialog' : undefined}
			aria-modal={layout.blocking ? true : undefined}
			aria-labelledby={layout.blocking ? ids.title : undefined}
			aria-describedby={describedBy}
			data-testid="consent-banner-shell"
		>
			{#if !allInOne}
				{@render consentTag()}
			{/if}
			<section
				bind:this={cardEl}
				class={cardPart.class}
				style={cardPart.style}
				role={layout.blocking ? undefined : 'region'}
				aria-labelledby={layout.blocking ? undefined : ids.title}
				tabindex="-1"
				data-testid="consent-banner-card"
			>
				{#if barCollapsed}
					<h2
						class={barTitlePart.class}
						style={barTitlePart.style}
						id={ids.title}
						data-testid="consent-banner-title"
						{...langAttributes(titleLang)}
					>
						{titleText}
					</h2>
					<div class={cx(noStyle, presentation.row)}>
						<p
							class={barDescriptionPart.class}
							style={barDescriptionPart.style}
							id={ids.description}
							data-inth-carrier={bodyCarrier}
							data-testid="consent-banner-description"
							{...langAttributes(bodyLang)}
							use:sessionControl={{
								carrier: bodyCarrier,
								surface: envelopeSurface,
							}}
						>
							{bodyText ?? ''}<InlineLegalLinks
								links={barLinks}
								testIdPrefix="consent-banner-legal-link"
							/>
						</p>
						<div
							class={barActionsPart.class}
							style={barActionsPart.style}
							data-testid="consent-banner-footer"
						>
							{@render sessionNoticeButton(true)}
							{@render summaryRow(true)}
						</div>
						{@render closeButton()}
					</div>
					{@render status()}
				{:else}
					<div
						class={headerPart.class}
						style={headerPart.style}
						data-testid="consent-banner-header"
					>
						<h2
							class={titlePart.class}
							style={titlePart.style}
							id={ids.title}
							data-testid="consent-banner-title"
							{...langAttributes(titleLang)}
						>
							{titleText}
						</h2>
						<p
							class={descriptionPart.class}
							style={descriptionPart.style}
							id={ids.description}
							data-inth-carrier={bodyCarrier}
							data-testid="consent-banner-description"
							{...langAttributes(bodyLang)}
							use:sessionControl={{
								carrier: bodyCarrier,
								surface: envelopeSurface,
							}}
						>
							{bodyText ?? ''}<InlineLegalLinks
								{links}
								testIdPrefix="consent-banner-legal-link"
							/>
						</p>
						{@render closeButton()}
					</div>
					{#if allInOne}
						<div
							class={expandAllInOnePart.class}
							style={expandAllInOnePart.style}
							data-testid="consent-banner-expand-panel"
						>
							{@render scrollArea()}
							{#if tag}
								<div class={cx(noStyle, presentation.tagSlot)}>
									{@render consentTag()}
								</div>
							{/if}
						</div>
					{:else}
						<div
							bind:this={panelEl}
							class={expandPanelPart.class}
							style={expandPanelPart.style}
							id={ids.panel}
							data-open={expanded}
							inert={!expanded}
							data-testid="consent-banner-expand-panel"
						>
							<div class={cx(noStyle, expandStyles.inner)}>
								{@render scrollArea()}
							</div>
						</div>
					{/if}
					{@render status()}
					<div
						class={footerPart.class}
						style={footerPart.style}
						data-testid="consent-banner-footer"
					>
						{#if asSettings && !settingsEU}
							{@render doneButton()}
						{:else if asSettings || (optionsOpen && !notice)}
							{@render sessionOptionsFooter()}
						{:else}
							{@render sessionNoticeButton(false)}
							{@render summaryRow(false)}
						{/if}
					</div>
				{/if}
			</section>
		</div>
	</div>
{/if}
