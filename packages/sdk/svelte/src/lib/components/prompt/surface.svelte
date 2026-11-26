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
	const focusReturnTarget = function focusReturnTarget(): void {
		restoreFocus({ fallbacks: RETURN_TARGETS });
	};

	/** Exits are 160ms; the controllers add their own slack. */
	const EXIT_MS = 160;

	/**
	 * How long Customize waits for its options to render folded before it
	 * opens without them. Longer than a warm or local load takes, short
	 * enough that a slow one still answers the press.
	 */
	const OPEN_WAIT_MS = 200;

	/**
	 * How long a contract-1 choice keeps the prompt as it stood when it was
	 * pressed, if the banner is still there. It records as it is pressed,
	 * so its banner leaves well inside this.
	 */
	const CHOICE_HOLD_MS = 1000;

	/**
	 * The longest a contract-2 choice keeps the prompt held and out of
	 * reach while core answers. Core answers at once unless it has to
	 * refresh or send earlier acts first; past this the banner takes input
	 * again.
	 */
	const CHOICE_LIMIT_MS = 5000;

	/** Contract 2: the settings actions the open choices' footer renders. */
	const SESSION_OPTION_ACTIONS: ReadonlySet<string> = new Set([
		'reject',
		'accept',
		'save',
		'dismiss',
	]);
</script>

<script lang="ts">
	/**
	 * The consent prompt: a Card, Banner or Drawer that
	 * shows the same content, copy and decisions in every presentation. The
	 * stylesheets of one presentation reach the page, so it downloads only
	 * the presentation it renders. Its own draft backs the category
	 * switches, so Save records exactly what the options show.
	 */
	import { commitBannerChoice, resolveOptOutState } from '@inth/sdk/engine';
	import type {
		BannerCommitAction,
		LegalLinks as LegalLinksType,
		Model,
		PresentationAction,
		ResolvedConsentPresentation,
	} from '@inth/sdk/engine';
	import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
	import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
	import {
		EARLY_CONSENT_TAP_SCRIPT,
		replayEarlyConsentTaps,
	} from '@inth/sdk/surface-actions';
	import {
		announcementText,
		resolveBannerAllowedAnnouncement,
		resolvePrivacyChoicesBannerCopy,
		resolvePrivacyChoicesVariant,
	} from '@inth/sdk/surface-state';
	import {
		afterMotion,
		attachLiveRegion,
		attachPageBlock,
		attachScrollFades,
		attachTopLayerTrap,
		deepActiveElement,
		restoreFocus,
	} from '@inth/sdk/ui/primitives/surface';
	import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
	import barStyles from '@inth/sdk/ui/styles/components/consent-banner';
	import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
	import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { resolveBrandingTag, tabbableElements } from '@inth/sdk/ui/utils';
	import type {
		SurfaceHost,
		SurfaceState,
	} from '@inth/sdk/ui/utils/envelope-controller';
	import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
	import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
	import { onMount, untrack } from 'svelte';

	import { getConsentContext } from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import { getSessionSurface, sessionControl } from '../../session-binding';
	import { registerDialogWarmer, warmDialog } from '../../warm-dialog';
	import ConsentButton from '../action-button.svelte';
	import BrandMark from '../icons/brand-mark.svelte';
	import InlineLegalLinks from '../inline-legal-links.svelte';
	import { createSurfaceDraft } from '../parts/create-surface-draft.svelte';
	import { rightsBundleOf } from '../parts/rights-bundle.model';
	import { cx, part } from '../parts/surface-parts.model';
	import { useOptOutReceiptData } from '../parts/use-opt-out-receipt-data.svelte';
	import { usePhoneLayout } from '../parts/use-phone-layout.svelte';
	import { useReducedMotion } from '../parts/use-reduced-motion.svelte';
	import { useSurfaceSession } from '../parts/use-surface-session.svelte';
	import SurfaceStyles from '../surface-styles.svelte';
	import CloseButton from './close-button.svelte';
	import { presentationSheets } from './prompt-sheets.model';

	type Phase = 'hidden' | 'shown' | 'leaving';

	/**
	 * A choice made here: the prompt as it stood when it was pressed, which
	 * it renders until it leaves or the choice is refused. `state` is the
	 * contract-2 state it was made in, `null` under contract 1.
	 */
	interface Choice {
		readonly state: SurfaceState | null;
		readonly expanded: boolean;
	}

	const DEFAULT_MODELS: Model[] = ['opt-in', 'opt-out'];
	/** The envelope action each of the prompt's commits presses (contract 2). */
	const SESSION_COMMITS = {
		allow: 'accept',
		refuse: 'reject',
		save: 'save',
	} as const satisfies Record<BannerCommitAction, SurfaceAction>;
	const DEFAULT_ACTION_GROUPS: readonly (readonly PresentationAction[])[] = [
		['reject', 'accept'],
		['customize'],
	];
	const CARD_LINKS: (keyof LegalLinksType)[] = [
		'privacyPolicy',
		'cookiePolicy',
	];

	let {
		container,
		noStyle = false,
		disableAnimation: localDisableAnimation,
		legalLinks,
		hideBranding = false,
		models = DEFAULT_MODELS,
		title,
		description,
		rejectButtonText,
		acceptButtonText,
		customizeButtonText,
		dismissButtonText,
		actionGroups = DEFAULT_ACTION_GROUPS,
		class: className,
	}: {
		container: NonNullable<ResolvedConsentPresentation['container']>;
		noStyle?: boolean;
		disableAnimation?: boolean;
		legalLinks?: (keyof LegalLinksType)[] | null;
		hideBranding?: boolean;
		models?: Model[];
		title?: string;
		description?: string;
		rejectButtonText?: string;
		acceptButtonText?: string;
		customizeButtonText?: string;
		dismissButtonText?: string;
		/**
		 * The first-layer actions the policy allows, in the host's order and
		 * groups. Absent, every action shows in the default order.
		 */
		actionGroups?: readonly (readonly PresentationAction[])[];
		/** `ConsentBanner`'s `class`, merged into the root's `consentBanner` slot. */
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = useSurfaceSession();
	// Contract 2: the envelope controller drives the prompt (impl/sdk.md §4.2).
	const envelopeSurface = getSessionSurface();
	const liveState = $derived(envelopeSurface?.state ?? null);
	const liveBanner = $derived(liveState?.banner ?? null);
	const receiptData = useOptOutReceiptData();
	const phoneLayout = usePhoneLayout();
	const systemMotion = useReducedMotion();
	const surfaceDraft = createSurfaceDraft();
	const uid = $props.id();
	const ids = {
		panel: `inth-pc-${uid}-panel`,
		prefix: `inth-pc-${uid}`,
		title: `inth-pc-${uid}-title`,
	};
	const saveSource = 'banner';

	// The prompt keeps what it shows while it animates out, as contract 1's
	// does (BNR-06). The controller drops its banner the moment the first
	// layer is answered, so the exit renders the last state that had one.
	let heldState = $state.raw<SurfaceState | null>(
		untrack(() => (liveBanner ? liveState : null))
	);
	$effect.pre(() => {
		const live = liveState;
		if (live?.banner) {
			heldState = live;
		}
	});
	// A choice made here freezes the prompt as it stood when it was
	// pressed: recording it changes the envelope (its Reject and Accept go)
	// and folds the options a moment before the banner is answered, and the
	// prompt must not redraw itself on its way out.
	let choice = $state.raw<Choice | null>(null);
	/** The state the prompt renders: the press's, the held one, or the live one. */
	const env = $derived.by((): SurfaceState | null => {
		if (!liveState) {
			return null;
		}
		if (choice?.state) {
			return choice.state;
		}
		return !liveBanner && heldState?.banner ? heldState : liveState;
	});
	const shownBanner = $derived(env?.banner ?? null);

	const snapshot = $derived(consent.snapshot);
	const translations = $derived(consent.state.copy);
	// The exit keeps the layout it showed with, too: an answered first
	// layer resolves another (a notice never blocks; what follows it may).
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
			case 'drawer':
				return drawerStyles;
			default:
				return cardStyles;
		}
	});
	const sheets = $derived(presentationSheets(shownContainer.desktop.type));
	const activeUI = $derived(snapshot.activeUI ?? 'none');
	// The kernel's effective model, as React reads it: a policy that is
	// not `iab` keeps its own model while an IAB vendor list is loaded.
	const model = $derived(
		(snapshot.resolution.status === 'matched' ? snapshot.model : null) ??
			'opt-in'
	);
	// The banner's own view: delivery that ends the first layer does not change it.
	const shownEnvelope = $derived(shownBanner?.view.envelope ?? env?.envelope);
	const variant = $derived.by(() => {
		if (!env) {
			return resolvePrivacyChoicesVariant({ ...snapshot.policyRule, model });
		}
		return shownEnvelope?.firstLayer === 'notice' ? 'notice' : 'choice';
	});
	// Contract 2: from the first time a first layer is due until the person answers it.
	const wantsShow = $derived(
		liveState
			? liveBanner !== null && activeUI !== 'dialog'
			: consent.state.hasConsentUi &&
					activeUI === 'banner' &&
					models.includes(model) &&
					variant !== 'none'
	);
	// The component's own setting wins over the provider's.
	const animationOff = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);
	// The system setting counts even when the host turned animation on, as
	// in React: a prompt that should not move never plays its exit.
	const noMotion = $derived(animationOff || systemMotion.reduced);
	const textDirection = $derived(
		getTextDirection(consent.state.translations?.language)
	);

	let phase = $state<Phase>(untrack(() => (wantsShow ? 'shown' : 'hidden')));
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
	/** A choice was made here: release, announce and return focus as the prompt leaves. */
	let committed: string | null = null;
	/**
	 * The hold of the contract-2 press `committed` speaks for, until core
	 * has answered it. A press core refuses takes back only its own
	 * announcement; one still unanswered announces nothing, however the
	 * prompt came to leave.
	 */
	let committedBy: Choice | null = null;
	/** The hold of the last press core recorded: its announcement may run. */
	let recordedBy = $state.raw<Choice | null>(null);
	/** The button a contract-2 choice was pressed with, for focus after a refusal. */
	let pressedWith: HTMLElement | null = null;
	let pendingPanelFocus = false;
	/** Folding the options returns focus to Customize once it renders again. */
	let pendingExpandFocus = false;
	/** Customize was pressed before its options rendered: they open once they have. */
	let pendingOpen = false;
	/** Opens them anyway once the wait is over, so a slow load still answers the press. */
	let openDeadline: ReturnType<typeof setTimeout> | undefined;

	const allInOne = $derived(layout.flow === 'all-in-one');
	const bar = $derived(layout.type === 'banner');
	// The exit keeps the options as they were shown, open or folded
	// (BNR-06): a choice made here keeps how they stood when it was pressed.
	const liveExpanded = $derived(!allInOne && surface.state.expanded);
	let heldExpanded = $state(untrack(() => liveExpanded));
	$effect.pre(() => {
		const now = liveExpanded;
		if (wantsShow) {
			heldExpanded = now;
		}
	});
	// Held from the press until the exit ends.
	const frozen = $derived(choice !== null && wantsShow);
	const expanded = $derived(
		!allInOne && (choice?.expanded ?? (wantsShow ? liveExpanded : heldExpanded))
	);
	const barCollapsed = $derived(bar && !expanded);
	const showing = $derived(phase !== 'hidden');
	const blocking = $derived(layout.blocking && phase === 'shown');
	const optionsOpen = $derived(allInOne || expanded);
	let panelWanted = $state(false);
	const wantPanel = $derived(panelWanted || optionsOpen);
	const confirmOpen = $derived(Boolean(liveState?.confirm));
	const controller = $derived(envelopeSurface?.store.controller);

	// Follow the kernel. Opening the dialog removes the prompt at once, even
	// mid-exit (PERM-05); any other end plays the exit, unless there is no
	// motion to play.
	$effect.pre(() => {
		const want = wantsShow;
		const ui = activeUI;
		const still = noMotion;
		untrack(() => {
			let next: Phase = phase;
			if (want) {
				next = 'shown';
			} else if (phase === 'shown') {
				next = ui === 'dialog' || still ? 'hidden' : 'leaving';
			} else if (phase === 'leaving' && ui === 'dialog') {
				next = 'hidden';
			}
			if (next !== phase) {
				phase = next;
			}
		});
	});

	// A hold belongs to the banner its choice was made on. One that shows
	// again before the exit ends (a new policy asks again), or another
	// policy's banner that replaced it without leaving first, starts clean
	// and takes input. The same banner redrawn (an earlier press of it came
	// back stale) keeps a later press's hold. The exit over, the next
	// banner starts from the surface session, and nothing renders the held
	// state any more.
	$effect.pre(() => {
		const current = choice;
		const now = phase;
		const want = wantsShow;
		const live = liveBanner;
		untrack(() => {
			if (
				current !== null &&
				(now === 'hidden' ||
					(want && now === 'leaving') ||
					(current.state !== null &&
						live !== null &&
						current.state.banner?.policy !== live.policy))
			) {
				choice = null;
			}
			if (now === 'hidden' && live === null && heldState !== null) {
				heldState = null;
			}
		});
	});

	// A banner that was replaced says nothing for a press the old one never
	// answered here.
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

	// A hold has a limit, so a banner never stays out of reach: contract 1
	// records its choice as it is pressed, and a contract-2 answer that
	// takes this long has hung.
	$effect(() => {
		if (!frozen) {
			return;
		}
		const made = untrack(() => choice);
		const timer = setTimeout(
			() => {
				if (choice === made) {
					choice = null;
				}
			},
			made?.state === null ? CHOICE_HOLD_MS : CHOICE_LIMIT_MS
		);
		return () => clearTimeout(timer);
	});

	// The prompt takes no input while its choice is in flight (PERM-05).
	// One that core refused gives focus back to the button that made it.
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
			// Focus went nowhere while the prompt was out of reach: the page's
			// body, or the host of the shadow root the prompt is in.
			const scope = rootEl?.getRootNode();
			const active = deepActiveElement(document);
			const nowhere =
				active === null ||
				active === document.body ||
				(typeof ShadowRoot !== 'undefined' &&
					scope instanceof ShadowRoot &&
					active === scope.host);
			if (nowhere) {
				// The button, or the card when the refusal redrew it away.
				(pressed.isConnected ? pressed : cardEl)?.focus({
					preventScroll: true,
				});
			}
		});
	});

	// All-in-one has nothing to fold. An expansion left from the phone
	// Drawer would reopen when the viewport narrows again, and Escape would
	// spend a press folding it with no Customize to focus (PERM-13).
	$effect(() => {
		if (!allInOne) {
			return;
		}
		pendingExpandFocus = false;
		if (surface.state.expanded) {
			untrack(() => surface.session.collapse());
		}
	});

	// Contract 2: choices shown in place are the session's settings (§2.5:
	// the wording formatter loads when they first show); folding them
	// without Save drops the draft and records nothing (§3.4).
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
		const root = rootEl;
		if (phase !== 'leaving' || !root) {
			return;
		}
		return afterMotion(
			root.querySelector('*') ?? root,
			() => {
				phase = 'hidden';
			},
			{ duration: EXIT_MS, reducedMotion: untrack(() => noMotion) }
		);
	});

	// The page's status region outlives the prompt, so the outcome of a
	// choice is read after the prompt leaves (BNR-06).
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

	// Blocking (BNR-13): the shell, card and tag together, is the modal
	// boundary (PERM-08). Focus moves to the card and stays in the shell.
	// Declared before the focus return below: Svelte tears an effect down
	// when it re-runs, in order, and focus can't land on an inert page.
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

	// After a choice: the page is released, the outcome is announced in the
	// page's status region, and focus moves to "Your Privacy Choices"
	// (BNR-06). Not when the dialog took over, and not for a contract-2
	// press core has not answered yet: it speaks once it is recorded.
	$effect(() => {
		const current = phase;
		const ui = activeUI;
		const answered = recordedBy;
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
			if (ui === 'dialog') {
				return;
			}
			if (message) {
				pageRegion?.announce(message);
			}
			const active = document.activeElement;
			if (!active || active === document.body || rootEl?.contains(active)) {
				focusReturnTarget();
			}
		});
	});

	// Escape folds the options or closes a confirmation, never the prompt
	// (PERM-03, PERM-15). A prompt whose choice is in flight takes no input,
	// this key included: the listener is the document's, which `inert` on
	// the prompt does not reach.
	$effect.pre(() => {
		if (phase !== 'shown' || frozen) {
			return;
		}
		const { session } = surface;
		const layoutBlocking = layout.blocking;
		const lifting = confirmOpen;
		const current = controller;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			const focusInside = Boolean(shellEl?.contains(document.activeElement));
			// Customize is still waiting for its options: Escape takes it back.
			if (pendingOpen && (layoutBlocking || focusInside)) {
				pendingOpen = false;
				clearTimeout(openDeadline);
				event.preventDefault();
				return;
			}
			// Contract 2: the rights row's open confirmation closes first, as
			// contract 1's does (PERM-15). The lift stays unconfirmed.
			if (lifting && current && (layoutBlocking || focusInside)) {
				current.cancelLift();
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
				pendingExpandFocus = true;
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	// A failed load leaves the options empty, so the next trigger (a warm,
	// Customize, or the prompt showing again) loads them again. Only the
	// latest load fills them.
	let panelAttempt = $state(0);
	let panelFailed = false;
	const retryPanel = function retryPanel() {
		if (panelFailed) {
			panelFailed = false;
			panelAttempt += 1;
		}
	};
	$effect(() => {
		if (phase === 'shown') {
			untrack(retryPanel);
		}
	});

	// The options load with Customize; warm them on intent and with the
	// dialog's idle warming while the prompt shows.
	$effect(() => {
		if (phase !== 'shown' || allInOne) {
			return;
		}
		return registerDialogWarmer(() => {
			void preloadPanel();
			retryPanel();
		});
	});

	$effect(() => {
		// Read so each retry starts a new load.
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

	// The first control of the options takes focus once they render.
	$effect(() => {
		if (!(expanded && panelReady && pendingPanelFocus)) {
			return;
		}
		pendingPanelFocus = false;
		// The panel's own rules arrive with it, and its content becomes
		// visible as they apply; try again for a few frames until it can
		// take focus.
		let frames = 0;
		let handle = 0;
		const focusFirst = () => {
			const first = scrollEl ? tabbableElements(scrollEl)[0] : undefined;
			first?.focus({ preventScroll: true });
			if (!first || document.activeElement !== first) {
				frames += 1;
				if (frames < 20) {
					handle = requestAnimationFrame(focusFirst);
				}
			}
		};
		focusFirst();
		return () => cancelAnimationFrame(handle);
	});

	$effect(() => {
		if (!expanded && pendingExpandFocus) {
			pendingExpandFocus = false;
			untrack(() => expandEl)?.focus({ preventScroll: true });
		}
	});

	// Scroll-edge fades (LAY-08) on whichever scroll area shows.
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

	const bundle = $derived(rightsBundleOf(snapshot, receiptData.current));
	const gpc = $derived(resolveOptOutState(snapshot).lock === 'gpc-active');
	const copy = $derived(
		resolvePrivacyChoicesBannerCopy(translations, { bundle, gpc, variant })
	);

	// Contract 2: the first layer's text is the pack's alone; a slot it did
	// not send renders empty (the controller reports it). Text kept in
	// another language gets `lang` and `dir` (§5.4).
	const bannerText = (
		which: 'title' | 'body',
		own: string | undefined,
		stock: string
	) =>
		env
			? (shownBanner?.[which]?.text ??
				(which === 'title' ? env.title : env.description) ??
				'')
			: (own ?? stock);
	const bannerLang = (which: 'title' | 'body') => {
		const shown = shownBanner?.[which];
		return shown && shown.lang !== env?.text.language ? shown.lang : undefined;
	};
	/** `lang` and `dir` for text kept in another language, else nothing. */
	const langAttributes = (lang: string | undefined) =>
		lang ? { dir: getTextDirection(lang), lang } : {};
	const titleText = $derived(bannerText('title', title, copy.title));
	const bodyText = $derived(bannerText('body', description, copy.description));
	const barBodyText = $derived(
		bannerText('body', description, copy.barDescription)
	);
	const titleLang = $derived(bannerLang('title'));
	const bodyLang = $derived(bannerLang('body'));
	// The first layer's notice text delivers its notice (§4.6).
	const bodyCarrier = $derived(shownBanner?.body ? 'firstLayer' : undefined);
	const notice = $derived(variant === 'notice');
	/**
	 * The footer the buttons render from: settings' once a choice's options
	 * show. A notice keeps its first layer's footer (OK) with its options
	 * open, as contract 1 does.
	 */
	const sessionFooter = $derived(
		optionsOpen && !notice
			? (env?.settings ?? shownBanner?.footer)
			: shownBanner?.footer
	);
	const equalWeight = $derived(
		envelopeSurface && sessionFooter
			? envelopeSurface.parts.equalWeight(sessionFooter, theme.theme)
			: undefined
	);
	/** The envelope control an action presses, for the render check. */
	const controlOf = (action: SurfaceAction) => {
		const id = sessionFooter?.controls[action];
		return id === 'save' ? undefined : id;
	};
	/**
	 * Under a session, a button's text is the pack's alone: its control's
	 * label, or Save's (`control.save`), which is no envelope control.
	 */
	const sessionLabel = (action: SurfaceAction) => {
		const id = controlOf(action);
		const entry =
			id === undefined
				? undefined
				: (shownEnvelope?.controls.find((c) => c.id === id) ??
					env?.envelope?.controls.find((c) => c.id === id));
		return entry && env ? env.text.label(entry) : (env?.labels[action] ?? '');
	};
	/** A button's text: the pack's under a session, else the prop or the stock copy. */
	const labelFor = (
		action: SurfaceAction,
		own: string | undefined,
		fallback: string
	) => (env ? sessionLabel(action) : (own ?? fallback));
	// Contract 2: a notice's own action, contract 1's "Do not sell or
	// share" link: its first-layer right link, else its settings link. It
	// opens the rights in place and is bound to its control.
	const sessionNotice = $derived(
		envelopeSurface && env ? envelopeSurface.parts.noticeAction(env) : null
	);
	// Contract 2: Close, only when the site's presentation asks for it.
	const sessionClose = $derived(
		envelopeSurface && env ? envelopeSurface.parts.close(env) : null
	);

	const expandedText = $derived(
		env ? env.slots['announce.expanded'] : copy.expanded
	);
	/** Opens the options and says so. */
	const open = function open() {
		surface.session.expand();
		surface.session.announce(expandedText);
	};
	const expand = function expand() {
		void preloadPanel();
		retryPanel();
		panelWanted = true;
		pendingPanelFocus = true;
		// A collapsed Banner has no folded panel: opening it swaps its row
		// for the header and the options, as before.
		if (panelReady || barCollapsed) {
			open();
			return;
		}
		// The options and the rules that fold them arrive with their chunk.
		// They open once they have rendered folded, so the height animates
		// from the folded panel to the rows; opened at once, the panel would
		// jump to its full height when the rules arrive. A load that takes
		// longer than the wait opens as it used to, so the press is answered.
		pendingOpen = true;
		clearTimeout(openDeadline);
		openDeadline = setTimeout(() => {
			if (pendingOpen) {
				pendingOpen = false;
				open();
			}
		}, OPEN_WAIT_MS);
	};
	// A pending open ends with the prompt: one that left, gave way to the
	// dialog or now shows its options from the start opens nothing later.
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
			// The folded panel needs a computed style before it opens, or the
			// browser has nothing to animate from.
			void folded?.offsetHeight;
			// Its rules arrived with its rows, so the browser has just started
			// to animate from the unstyled panel to the folded one (the rows
			// fading out). End those transitions at once: the panel opens from
			// folded, its rows fading in as the height grows. Only
			// transitions: an animation a site runs inside the options is its
			// own, and one that never ends cannot be finished.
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

	/** A choice was pressed: hold the prompt as it stands, and open nothing after it. */
	const hold = function hold(): Choice {
		pendingOpen = false;
		clearTimeout(openDeadline);
		const made: Choice = { expanded, state: env };
		choice = made;
		return made;
	};

	// Contract 2: Customize opens the session's settings in place.
	const inPlaceHost: SurfaceHost = {
		// The choice that closes the settings answers the banner, which
		// leaves as it is shown: nothing folds first.
		closeSettings: () => undefined,
		openSettings: () => {
			if (!allInOne) {
				expand();
			}
		},
	};

	/**
	 * Holds the prompt as it stands from a contract-2 press until core has
	 * answered it (`answer` resolves whether it was recorded). `said` is
	 * what the press announces once recorded (`''`: nothing).
	 */
	const heldUntil = function heldUntil(
		said: string,
		answer: () => Promise<boolean>
	) {
		const made = hold();
		committed = said;
		committedBy = made;
		// The button itself, inside a shadow root too. A click that did not
		// focus its button (a pointer in Safari) has none to return to.
		const pressed = deepActiveElement(document);
		pressedWith =
			pressed instanceof HTMLElement && rootEl?.contains(pressed)
				? pressed
				: null;
		const settle = async () => {
			// Recorded, it ends the banner, which leaves as it is held.
			// Refused (the view changed under it) or failed, the banner
			// stays, shows what it has now and has nothing to announce.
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
		// An action settings do not offer acts on the banner's footer.
		const onSettings =
			layer === 'settings' &&
			(action === 'save' || env.settings?.controls[action] !== undefined);
		const actions = onSettings
			? env.actions.as('banner')
			: (shownBanner?.actions ?? env.actions);
		if (action === 'customize') {
			actions.act(action, inPlaceHost);
			return;
		}
		let said = env.slots['announce.saved'];
		if (action === 'reject') {
			said = env.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		heldUntil(said, () => actions.acted(action, inPlaceHost));
	};
	// Contract 2: Close ends the prompt as the pack says closing does, with
	// nothing to announce, and the prompt leaves as it stands.
	const closeNow = function closeNow() {
		const actions = shownBanner?.actions;
		if (!actions) {
			return;
		}
		heldUntil('', () => actions.closed());
	};

	const commit = function commit(
		action: BannerCommitAction,
		actionAt?: number
	) {
		if (env) {
			sessionAct(
				SESSION_COMMITS[action],
				action === 'save' || (optionsOpen && !notice) ? 'settings' : 'first'
			);
			return;
		}
		hold();
		const { plan } = commitBannerChoice(consent.kernel, action, {
			actionAt,
			draft: action === 'save' ? (surfaceDraft.draft ?? undefined) : undefined,
			uiSource: saveSource,
		});
		let message = copy.saved;
		if (action === 'refuse') {
			message = copy.rejected;
		} else if (plan.keptOff !== null) {
			message = resolveBannerAllowedAnnouncement(translations, {
				bundle,
				gpc: plan.keptOff === 'gpc',
			});
		}
		committed = message;
	};
	const acknowledge = function acknowledge(actionAt?: number) {
		if (env) {
			sessionAct('dismiss', 'first');
			return;
		}
		committed = '';
		hold();
		surface.session.commit();
		// The kernel's command, which takes the time of a replayed tap.
		void consent.kernel.commands.dismissNotice(
			actionAt === undefined ? undefined : { actionAt }
		);
	};

	// The script that holds a tap on the server-rendered prompt made before
	// hydration. The browser renders the same markup, so hydration adopts
	// it; a script the browser inserts never runs. `inthHandle` gives it the
	// page's nonce when the provider has none.
	const earlyTapMarkup = `<script data-inth-early-tap${
		theme.nonce ? ` nonce="${theme.nonce.replaceAll('"', '&quot;')}"` : ''
	}>${EARLY_CONSENT_TAP_SCRIPT}</${'script'}>`;

	// A tap on the server-rendered prompt before it hydrated, which the
	// inline script held. It replays through this prompt's own handlers once
	// the engine has started and the policy resolved, so a choice commits
	// through this prompt's plan and Customize opens the options in place.
	// A choice records the time of the tap.
	const replayTap = function replayTap(tap: EarlyConsentTap) {
		if (tap.action === 'accept') {
			commit('allow', tap.at);
		} else if (tap.action === 'reject') {
			commit('refuse', tap.at);
		} else if (tap.action === 'dismiss') {
			acknowledge(tap.at);
		} else if (tap.action === 'customize' && !allInOne) {
			expand();
		}
	};

	// From here the prompt's own handlers work: stop the script, and replay
	// its tap once the runtime has started, which the provider does after
	// its children mounted.
	onMount(() => {
		// Under a session a tap replays only on the banner of the envelope it
		// was made on (§2.5 rule 2).
		if (envelopeSurface) {
			return replayEarlyTaps(envelopeSurface.store.controller, inPlaceHost);
		}
		let stop: (() => void) | undefined;
		let active = true;
		queueMicrotask(() => {
			if (active) {
				stop = replayEarlyConsentTaps(consent.kernel, {
					act: replayTap,
					categories: () => consent.state.consentCategories,
					started: () => consent.runtime.started,
				});
			}
		});
		return () => {
			active = false;
			stop?.();
		};
	});

	// The "Consent by [INTH]" tag (BNR-11, §5).
	let hostname = $state<string | undefined>(undefined);
	onMount(() => {
		({ hostname } = window.location);
	});
	const tag = $derived(
		hideBranding
			? null
			: resolveBrandingTag({
					branding: consent.state.branding,
					hostname,
					noStyle: true,
					styles: {},
					surface: 'banner',
				})
	);

	// The policy's first-layer actions, in the host's order. A notice's
	// "Your Privacy Choices" is the opt-out right, not an action, so it stays.
	// Contract 2: the envelope's groups, a notice's acknowledgement included,
	// as React renders them; Save waits for the choices, Customize opens
	// them in place (all-in-one shows them already, and a notice's is its
	// own action).
	const summaryGroups = $derived(
		(env ? (shownBanner?.footer.actionGroups ?? []) : actionGroups)
			.map((group) =>
				group.filter(
					(action) =>
						action === 'reject' ||
						action === 'accept' ||
						(action === 'customize' &&
							!(env !== null && (notice || allInOne))) ||
						(env !== null && action === 'dismiss')
				)
			)
			.filter((group) => group.length > 0)
	);
	const links = $derived(legalLinks === undefined ? CARD_LINKS : legalLinks);
	const barLinks = $derived(
		links?.filter((key) => key === 'privacyPolicy') ?? null
	);
	const appearance = (
		key: 'reject' | 'accept' | 'customize' | 'dismiss' | 'save',
		primary: boolean
	) => ({
		// Contract 2: the footer's own primary actions, as React reads them.
		...resolveActionAppearance(
			theme.theme,
			key,
			env ? (sessionFooter?.primaryActions.includes(key) ?? false) : primary
		),
		// Contract 2: a `weight: 'equal'` group renders with one look (§4.6).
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
	const tagPart = $derived(
		part(
			'consentBannerTag',
			theme.theme,
			[surfaceStyles.tag, presentation.tag],
			noStyle
		)
	);

	/** Under a session, whether the banner's footer offers `action`. */
	const offers = (action: SurfaceAction) =>
		!env || shownBanner?.footer.controls[action] !== undefined;
	/** Customize: under a session, the envelope's own act, which expands in place. */
	const customize = function customize() {
		if (env) {
			sessionAct('customize', 'first');
			return;
		}
		expand();
	};
	/** The notice's action: a right opens the rights in place; a settings link presses Customize. */
	const pressNotice = function pressNotice() {
		if (env && sessionNotice?.kind === 'settings') {
			sessionAct('customize', 'first');
			return;
		}
		if (env) {
			expand();
			return;
		}
		customize();
	};
	const groupClass = (group: readonly string[]) =>
		[actionGroupPart.class, equalWeight?.groupClass(group)]
			.filter(Boolean)
			.join(' ') || undefined;
</script>

<!-- A notice's rights action reads as a link, in the text-on-surface blue
     in both palettes (VIS-02). The collapsed bar has no panel to point at
     (PERM-09). A tap before hydration replays as Customize: the options
     expand in place. Contract 2: its label is the pack's, and it is bound
     to the control it presses. -->
{#snippet noticeButton(label: string, inBar: boolean)}
	{@const control = env ? sessionNotice?.control.id : controlOf('customize')}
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
		{#if env && sessionNotice?.label.lang}<span
				lang={sessionNotice.label.lang}
				dir={sessionNotice.label.dir}>{sessionNotice.label.text}</span
			>{:else if env}{sessionNotice?.label.text ?? ''}{:else}{labelFor(
				'customize',
				undefined,
				label
			)}{/if}
	</button>
{/snippet}

{#snippet expandButton(label: string, inBar: boolean)}
	{#if notice}
		{@render noticeButton(label, inBar)}
	{:else}
		<ConsentButton
			onref={(element) => {
				expandEl = element;
			}}
			action="custom-consent"
			performDefaultAction={false}
			{...appearance('customize', true)}
			{noStyle}
			aria-expanded={expanded}
			aria-controls={inBar ? undefined : ids.panel}
			data-action="customize"
			data-testid="consent-banner-customize-button"
			envelopeControl={controlOf('customize')}
			onclick={customize}
			onfocus={warm}
			onpointerenter={warm}
		>
			{labelFor('customize', undefined, label)}
		</ConsentButton>
	{/if}
{/snippet}

<!-- Contract 2: the notice's own action, hidden once its options show. -->
{#snippet sessionNoticeButton(inBar: boolean)}
	{#if sessionNotice && !optionsOpen}
		{@render noticeButton('', inBar)}
	{/if}
{/snippet}

{#snippet refuseButton(label: string)}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('reject', false)}
		{noStyle}
		data-action="reject"
		data-testid="consent-banner-reject-button"
		envelopeControl={controlOf('reject')}
		onclick={() => commit('refuse')}
	>
		{labelFor('reject', rejectButtonText, label)}
	</ConsentButton>
{/snippet}

{#snippet allowButton(label: string)}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('accept', false)}
		{noStyle}
		data-action="accept"
		data-testid="consent-banner-accept-button"
		envelopeControl={controlOf('accept')}
		onclick={() => commit('allow')}
	>
		{labelFor('accept', acceptButtonText, label)}
	</ConsentButton>
{/snippet}

{#snippet okButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('dismiss', true)}
		{noStyle}
		data-action="dismiss"
		data-testid="consent-banner-dismiss-button"
		envelopeControl={controlOf('dismiss')}
		onclick={() => acknowledge()}
	>
		{labelFor('dismiss', dismissButtonText, copy.ok)}
	</ConsentButton>
{/snippet}

{#snippet saveButton()}
	<ConsentButton
		action="custom-consent"
		performDefaultAction={false}
		{...appearance('save', true)}
		themeKey="consentBannerSaveButton"
		{noStyle}
		data-action="save"
		data-testid="consent-banner-save-button"
		onclick={() => commit('save')}
	>
		{labelFor('save', undefined, copy.save)}
	</ConsentButton>
{/snippet}

{#snippet actionGroup(first: string, second: string)}
	<div
		class={groupClass(['reject', 'accept'])}
		style={actionGroupPart.style}
		data-testid="consent-banner-footer-sub-group"
	>
		{@render refuseButton(first)}
		{@render allowButton(second)}
	</div>
{/snippet}

{#snippet summaryButton(action: PresentationAction, inBar: boolean)}
	{#if action === 'reject'}
		{@render refuseButton(copy.reject)}
	{:else if action === 'accept'}
		{@render allowButton(copy.accept)}
	{:else if action === 'dismiss'}
		{@render okButton()}
	{:else}
		{@render expandButton(
			customizeButtonText ?? (inBar ? copy.expandBar : copy.expand),
			inBar
		)}
	{/if}
{/snippet}

<!-- Every presentation, the collapsed Banner included, keeps the host's
     groups and their `consentBannerFooterSubGroup` part. -->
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
		{@render refuseButton(copy.rejectExpanded)}
	{:else if action === 'accept'}
		{@render allowButton(copy.acceptExpanded)}
	{:else if action === 'save'}
		{@render saveButton()}
	{:else if action === 'dismiss'}
		{@render okButton()}
	{/if}
{/snippet}

<!-- Contract 2: with a choice's options open, the settings' actions in
     their groups; a group of one is its button alone, as React renders it. -->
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

<!-- The × in the container's top corner: the header's last child, or the
     end of a collapsed Banner's row. -->
{#snippet closeButton()}
	{#if sessionClose && envelopeSurface}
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
			class={tagPart.class}
			style={tagPart.style}
			href={tag.href}
			target="_blank"
			rel="noreferrer"
			data-branding={tag.brand}
			data-testid="consent-banner-branding"
		>
			<span>{translations.common.securedBy}</span>
			<BrandMark
				mark={tag.brand === 'inth' ? 'inth' : 'c15t'}
				class={cx(noStyle, surfaceStyles.tagMark)}
			/>
			<span class={cx(noStyle, surfaceStyles.visuallyHidden)}>
				{tag.brand === 'inth' ? 'Inth' : 'c15t'}
			</span>
		</a>
	{/if}
{/snippet}

{#snippet scrollArea()}
	<div
		bind:this={scrollEl}
		class={cx(noStyle, expandStyles.scroll)}
		data-testid="consent-banner-body"
	>
		{#if wantPanel && Panel}
			<Panel
				{variant}
				idPrefix={ids.prefix}
				uiSource={saveSource}
				sessionState={env ?? undefined}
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

<!-- The page's status region outlives the prompt, so the outcome of a
     choice is read after the prompt leaves (BNR-06). It keeps its node. -->
<div
	bind:this={pageRegionEl}
	class={surfaceStyles.visuallyHidden}
	data-testid="consent-banner-announcement"
></div>

{#if showing}
	<!-- Before the buttons, so a tap on them is never missed. -->
	{@html earlyTapMarkup}
	<!-- Keyed: a new presentation inserts its own sheet. -->
	{#key sheets}
		<SurfaceStyles
			{sheets}
			{noStyle}
		/>
	{/key}
	<!-- A prompt on its way out, or whose choice is in flight, takes no
	     input (PERM-05). The early-tap script records `data-model` and
	     `data-prompt` with a tap, so a replay against another model or
	     prompt than the one the visitor saw is dropped (`stillApplies` in
	     core's `early-taps`). -->
	<div
		bind:this={rootEl}
		class={rootPart.class}
		style={rootPart.style}
		data-model={env ? undefined : model}
		data-container={env ? shownContainer.desktop.placement : undefined}
		data-prompt={shownBanner?.view.envelope.hash ?? snapshot.policyRule.prompt}
		data-placement={layout.placement}
		data-flow={layout.flow}
		data-edge-style={layout.edgeStyle}
		data-blocking={layout.blocking ? 'true' : undefined}
		data-close={sessionClose ? 'true' : undefined}
		data-expanded={expanded ? 'true' : undefined}
		data-state={phase === 'leaving' ? 'closed' : 'open'}
		data-variant={variant}
		data-animation={animationOff ? 'off' : undefined}
		data-testid="consent-banner-root"
		{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
		dir={env ? env.text.dir : textDirection}
		lang={env?.text.language}
		inert={phase === 'leaving' || frozen || undefined}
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
			data-testid="consent-banner-shell"
		>
			{#if !allInOne}
				{@render consentTag()}
			{/if}
			<!-- Blocking moves the dialog role to the shell (PERM-08). -->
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
							data-inth-carrier={bodyCarrier}
							data-testid="consent-banner-description"
							{...langAttributes(bodyLang)}
							use:sessionControl={{
								carrier: bodyCarrier,
								surface: envelopeSurface,
							}}
						>
							{barBodyText}<InlineLegalLinks
								links={barLinks}
								testIdPrefix="consent-banner-legal-link"
							/>
						</p>
						<div
							class={barActionsPart.class}
							style={barActionsPart.style}
							data-testid="consent-banner-footer"
						>
							{#if env}
								{@render sessionNoticeButton(true)}
								{@render summaryRow(true)}
							{:else if notice}
								{#if offers('customize')}
									{@render expandButton(
										customizeButtonText ?? copy.expandBar,
										true
									)}
								{/if}
								{#if offers('dismiss')}
									{@render okButton()}
								{/if}
							{:else}
								{@render summaryRow(true)}
							{/if}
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
							data-inth-carrier={bodyCarrier}
							data-testid="consent-banner-description"
							{...langAttributes(bodyLang)}
							use:sessionControl={{
								carrier: bodyCarrier,
								surface: envelopeSurface,
							}}
						>
							{bodyText}<InlineLegalLinks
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
						{#if env}
							{#if optionsOpen && !notice}
								{@render sessionOptionsFooter()}
							{:else}
								{@render sessionNoticeButton(false)}
								{@render summaryRow(false)}
							{/if}
						{:else if optionsOpen}
							{#if notice}
								{#if offers('dismiss')}
									{@render okButton()}
								{/if}
							{:else}
								{@render actionGroup(copy.rejectExpanded, copy.acceptExpanded)}
								{@render saveButton()}
							{/if}
						{:else if notice}
							{#if offers('customize')}
								{@render expandButton(
									customizeButtonText ?? copy.expand,
									false
								)}
							{/if}
							{#if offers('dismiss')}
								{@render okButton()}
							{/if}
						{:else}
							{@render summaryRow(false)}
						{/if}
					</div>
				{/if}
			</section>
		</div>
	</div>
{/if}
