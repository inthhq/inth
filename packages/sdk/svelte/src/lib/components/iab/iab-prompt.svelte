<script
	lang="ts"
	module
>
	import { importChunk } from '@inth/sdk/runtime/import-chunk';
	import {
		deepActiveElement,
		restoreFocus,
	} from '@inth/sdk/ui/primitives/surface';

	import type FoldingPanelComponent from './iab-folding-panel.svelte';

	let pendingFoldingPanel: Promise<typeof FoldingPanelComponent> | null = null;

	/**
	 * The IAB folding tabs body, loaded on Customize, partners link, reopen, or
	 * at once on a desktop side Drawer. One import shared by every prompt; a
	 * failed import is forgotten so the next try repeats it.
	 */
	const loadFoldingPanel = function loadFoldingPanel(): Promise<
		typeof FoldingPanelComponent
	> {
		pendingFoldingPanel ??= (async () => {
			try {
				return await importChunk(
					() => import('./iab-folding-panel.svelte'),
					(module) =>
						typeof module.default === 'function' ? module.default : undefined
				);
			} catch (error) {
				pendingFoldingPanel = null;
				throw error;
			}
		})();
		return pendingFoldingPanel;
	};

	const preloadFoldingPanel =
		async function preloadFoldingPanel(): Promise<void> {
			try {
				await loadFoldingPanel();
			} catch {
				// The next warm or open retries the import.
			}
		};

	const RETURN_TARGETS = [
		'[data-testid="privacy-choices-link"]',
		'[data-testid="consent-dialog-trigger"]',
	];

	const focusReturnTarget = function focusReturnTarget(
		opener: Element | null = null
	): (() => void) | undefined {
		if (restoreFocus({ fallbacks: RETURN_TARGETS, opener })) {
			return undefined;
		}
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
</script>

<script lang="ts">
	/**
	 * `IABConsentBanner`: IAB TCF 2.4 folding consent surface.
	 *
	 * Uses the same Card, Banner and Drawer shell as `ConsentBanner` and
	 * unfolds the TCF 2.4 Purposes and Vendors preference centre in place.
	 * Reopening via `<ConsentBannerTrigger />`, `<PrivacyChoicesLink />`, or
	 * `setActiveUI('dialog')` reopens the same surface already expanded with a
	 * close control.
	 */
	import {
		resolveConsentPresentation,
		resolveIABBannerSummary,
		resolveLayout,
	} from '@inth/sdk/engine';
	import type {
		ConsentContainer,
		ConsentEdgeStyle,
		Model,
		ResolvedConsentLayout,
	} from '@inth/sdk/engine';
	import { resolveIABBannerCopy } from '@inth/sdk/iab/headless';
	import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
	import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
	import { resolveIABCopy } from '@inth/sdk/surface-state';
	import {
		attachPageBlock,
		attachScrollFades,
		attachTopLayerTrap,
		containsComposed,
		focusExpandedPanel,
		readFocusModality,
	} from '@inth/sdk/ui/primitives/surface';
	import type { FocusModality } from '@inth/sdk/ui/primitives/surface';
	import buttonStyles from '@inth/sdk/ui/styles/components/button';
	import barStyles from '@inth/sdk/ui/styles/components/consent-banner';
	import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
	import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
	import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
	import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
	import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { getTextDirection, resolveBrandingTag } from '@inth/sdk/ui/utils';
	import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
	import { onMount, untrack } from 'svelte';

	import { focusBlocking } from '../../focus-blocking';
	import { getConsentContext } from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import { getSessionSurface } from '../../session-binding';
	import {
		holdIdleDialogWarming,
		registerDialogWarmer,
		warmDialog,
	} from '../../warm-dialog';
	import BrandMark from '../icons/brand-mark.svelte';
	import Icon from '../parts/icon.svelte';
	import { cx, part } from '../parts/surface-parts.model';
	import { usePhoneLayout } from '../parts/use-phone-layout.svelte';
	import SurfaceStyles from '../surface-styles.svelte';
	import { iabFirstPaintSheets } from './iab-first-paint-sheets';
	import type { IABContainerType } from './iab-first-paint-sheets';
	import { saveSessionIABSurface } from './save-session-iab';

	let {
		noStyle: localNoStyle,
		disableAnimation: localDisableAnimation,
		scrollLock: localScrollLock,
		trapFocus: localTrapFocus,
		primaryButton = 'customize' as 'reject' | 'accept' | 'customize',
		models = ['iab'] as Model[],
		container,
		edgeStyle,
		blockUntilChoice,
		initialTab,
		class: className,
	}: {
		/** Remove the stock styles. Defaults to the provider's `noStyle`. */
		noStyle?: boolean;
		/** Skip entrance/exit animations. Defaults to the provider's. */
		disableAnimation?: boolean;
		/** Lock page scroll when visible (legacy alias for `blockUntilChoice`). */
		scrollLock?: boolean;
		/** Trap keyboard focus when visible (legacy alias for `blockUntilChoice`). */
		trapFocus?: boolean;
		/** Specifies which button should be highlighted as primary. */
		primaryButton?: 'reject' | 'accept' | 'customize';
		/** Which consent models this banner responds to. */
		models?: Model[];
		/** A Card, Banner or Drawer, and where it sits. */
		container?: ConsentContainer;
		/** `inset` floats a Banner or Drawer off viewport edges; `flush` pins it. */
		edgeStyle?: ConsentEdgeStyle;
		/** Block the page until the visitor makes a choice. */
		blockUntilChoice?: boolean;
		/** Which tab the preference centre opens on when expanded or reopened. */
		initialTab?: HeadlessIABPreferenceTab;
		/** Merged into the root's `iabConsentBanner` slot. */
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const envelopeSurface = getSessionSurface();
	const phoneLayout = usePhoneLayout();

	const uid = $props.id();
	const titleId = `inth-iab-${uid}-title`;
	const descriptionId = `inth-iab-${uid}-description`;
	const panelId = `inth-iab-${uid}-panel`;

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);
	const disableAnimation = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);

	const iabState = $derived(consent.state.iab);
	const iabT = $derived(resolveIABCopy(consent.state.copy));
	const coreTranslations = $derived(consent.state.copy);

	const activeLanguage = $derived(
		(consent.snapshot.wording as { readonly language?: string } | null)
			?.language ??
			consent.snapshot.overrides?.language ??
			consent.state.translations?.language
	);
	const textDirection = $derived(getTextDirection(activeLanguage));

	const isReopened = $derived(consent.state.activeUI === 'dialog');
	const iabMatches = $derived(
		consent.state.model === 'iab' && models.includes('iab')
	);
	const summary = $derived(resolveIABBannerSummary(iabState));
	const isLoading = $derived(Boolean(iabState?.isLoadingGVL || !iabState?.gvl));

	const shouldShow = $derived(
		consent.state.hasConsentUI &&
			iabMatches &&
			iabState?.config.enabled === true &&
			((consent.state.activeUI === 'banner' && summary.isReady) || isReopened)
	);

	const legacyBannerBlocking = $derived(
		focusBlocking(
			'prompt',
			consent.state.presentation,
			{ scrollLock: localScrollLock, trapFocus: localTrapFocus },
			theme
		)
	);
	const legacyDialogBlocking = $derived(
		focusBlocking(
			'preferences',
			consent.state.presentation,
			{ scrollLock: localScrollLock, trapFocus: localTrapFocus },
			theme
		)
	);
	const policyBanner = $derived(
		resolveConsentPresentation({
			override: {
				blockUntilChoice: blockUntilChoice ?? legacyBannerBlocking,
			},
			policy: consent.snapshot.policyRule,
			presentation: consent.state.presentation,
			surface: 'prompt',
		})
	);
	const policyDialog = $derived(
		resolveConsentPresentation({
			override: {
				blocking: legacyDialogBlocking,
			},
			policy: consent.snapshot.policyRule,
			presentation: consent.state.presentation,
			surface: 'preferences',
		})
	);

	const resolveIABBlocking = function resolveIABBlocking(
		base: ResolvedConsentLayout,
		presentation: typeof consent.state.presentation
	): boolean {
		const explicitPromptBlocking = presentation?.prompt?.blockUntilChoice;
		if (explicitPromptBlocking !== undefined) {
			return explicitPromptBlocking;
		}
		if (blockUntilChoice === undefined) {
			return base.blocking || policyBanner.blocking;
		}
		return blockUntilChoice || base.placement === 'card-center';
	};

	const resolveBaseIABLayout = function resolveBaseIABLayout(
		presentation: typeof consent.state.presentation,
		viewport: 'phone' | 'desktop'
	): ResolvedConsentLayout & { type: IABContainerType } {
		const sessionLayout = envelopeSurface?.state.layout ?? null;
		const hasExplicitContainer =
			container !== undefined || edgeStyle !== undefined;

		if (sessionLayout && !hasExplicitContainer) {
			const picked = phoneLayout.phone
				? sessionLayout.phone
				: sessionLayout.desktop;
			if (picked.type !== 'pill') {
				return picked as ResolvedConsentLayout & { type: IABContainerType };
			}
			return resolveLayout({
				blockUntilChoice: picked.blocking,
				container: {
					edge: picked.placement === 'pill-top' ? 'top' : 'bottom',
					type: 'banner',
				},
				edgeStyle: 'inset',
				model: 'iab',
				prompt: 'choice',
				viewport,
			}) as ResolvedConsentLayout & { type: IABContainerType };
		}

		return resolveLayout({
			blockUntilChoice:
				blockUntilChoice ??
				presentation?.prompt?.blockUntilChoice ??
				policyBanner.blocking,
			container: container ?? presentation?.prompt?.container,
			edgeStyle: edgeStyle ?? presentation?.prompt?.edgeStyle,
			model: 'iab',
			prompt: 'choice',
			viewport,
		}) as ResolvedConsentLayout & { type: IABContainerType };
	};

	const resolveIABLayout =
		function resolveIABLayout(): ResolvedConsentLayout & {
			type: IABContainerType;
		} {
			const { presentation } = consent.state;
			const viewport = phoneLayout.phone ? 'phone' : 'desktop';
			const base = resolveBaseIABLayout(presentation, viewport);
			const blocking = resolveIABBlocking(base, presentation);
			return blocking === base.blocking ? base : { ...base, blocking };
		};

	const layout = $derived.by(resolveIABLayout);
	const effectiveBlocking = $derived(
		isReopened ? policyDialog.blocking : layout.blocking
	);

	const presentation: Readonly<Record<string, string>> = $derived.by(() => {
		switch (layout.type) {
			case 'banner':
				return barStyles;
			case 'drawer':
				return drawerStyles;
			default:
				return cardStyles;
		}
	});
	const sheets = $derived(iabFirstPaintSheets(layout.type));

	const allInOne = $derived(layout.flow === 'all-in-one');
	let expandedInBanner = $state(false);
	let selectedTab = $state<HeadlessIABPreferenceTab | null>(null);
	const expanded = $derived(allInOne || isReopened || expandedInBanner);
	const activeTab = $derived<HeadlessIABPreferenceTab>(
		selectedTab ??
			(isReopened ? consent.explicitIABTab : undefined) ??
			initialTab ??
			(isReopened ? iabState?.preferenceCenterTab : undefined) ??
			'purposes'
	);

	let FoldingPanel = $state<typeof FoldingPanelComponent | null>(null);
	let panelWanted = $state(untrack(() => allInOne || isReopened));
	let panelReady = $state(false);
	let panelAttempt = $state(0);
	let panelFailed = false;
	const wantPanel = $derived(panelWanted || expanded);

	const retryPanel = function retryPanel() {
		if (panelFailed) {
			panelFailed = false;
			panelAttempt += 1;
		}
	};

	const warm = function warm() {
		void preloadFoldingPanel();
		retryPanel();
		warmDialog();
	};

	let rootEl = $state<HTMLDivElement | null>(null);
	let shellEl = $state<HTMLDivElement | null>(null);
	let cardEl = $state<HTMLElement | null>(null);
	let panelEl = $state<HTMLDivElement | null>(null);
	let scrollEl = $state<HTMLDivElement | null>(null);
	let customizeBtnEl = $state<HTMLButtonElement | null>(null);

	let lateEntry = $state(false);
	let wasShown = untrack(() => shouldShow);
	$effect.pre(() => {
		const now = shouldShow;
		untrack(() => {
			if (now && !wasShown) {
				lateEntry = isLateEntry();
			}
			if (!now) {
				expandedInBanner = false;
				selectedTab = null;
				panelReady = false;
			}
			wasShown = now;
		});
	});

	// Lazy-load the folding panel whenever expanded or warmed.
	$effect(() => {
		void panelAttempt;
		if (!wantPanel || FoldingPanel) {
			return;
		}
		let active = true;
		const fill = async () => {
			try {
				const loaded = await loadFoldingPanel();
				if (active) {
					FoldingPanel = loaded;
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

	// Register idle warming when banner is visible and not already all-in-one.
	$effect(() => {
		if (!shouldShow || allInOne) {
			return;
		}
		const unregister = registerDialogWarmer(() => {
			void preloadFoldingPanel();
			retryPanel();
		});
		const releaseIdle =
			consent.state.activeUI === 'banner'
				? holdIdleDialogWarming(theme.preloadDialog)
				: undefined;
		return () => {
			releaseIdle?.();
			unregister();
		};
	});

	// Track opener and panel focus when reopened.
	let pendingPanelFocus: FocusModality | null = null;
	let opener: Element | null = null;
	let preReopened = false;
	$effect.pre(() => {
		const nowReopened = isReopened;
		untrack(() => {
			if (nowReopened && !preReopened) {
				opener = deepActiveElement(document);
				pendingPanelFocus = readFocusModality();
				selectedTab = null;
			}
			preReopened = nowReopened;
		});
	});

	// Restore focus when closing from reopened state or after saving a choice.
	let wasReopened = false;
	$effect(() => {
		const nowReopened = isReopened;
		const nowShown = shouldShow;
		let cancelFocus: (() => void) | undefined;
		untrack(() => {
			if (!nowReopened && wasReopened) {
				const prev = opener;
				opener = null;
				const active = deepActiveElement(document);
				const lost =
					active === null ||
					active === document.body ||
					Boolean(rootEl?.contains(active));
				if (lost) {
					if (nowShown) {
						cardEl?.focus({ preventScroll: true });
					} else {
						cancelFocus = focusReturnTarget(prev);
					}
				}
			}
			wasReopened = nowReopened;
		});
		return () => cancelFocus?.();
	});

	// Move focus into the expanded panel when reopened or unfolded.
	$effect(() => {
		const area = allInOne ? scrollEl : panelEl;
		const modality = pendingPanelFocus;
		if (!(expanded && panelReady && modality)) {
			return;
		}
		pendingPanelFocus = null;
		return focusExpandedPanel({
			container: () => area,
			fallback: () => untrack(() => cardEl),
			modality,
		});
	});

	// Page block + focus trap when blocking.
	$effect(() => {
		const root = rootEl;
		const shell = shellEl;
		if (!(shouldShow && effectiveBlocking && root && shell)) {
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

	// Scroll fades on the folding body's scroll area.
	$effect(() => {
		const area = scrollEl;
		if (!(area && expanded && shouldShow && panelReady)) {
			return;
		}
		return attachScrollFades(area);
	});

	const sessionClose = $derived(Boolean(envelopeSurface?.state.banner?.close));
	const showClose = $derived(isReopened || sessionClose);

	const handleClose = function handleClose() {
		expandedInBanner = false;
		selectedTab = null;
		consent.state.setActiveUI('none');
	};

	let pendingFoldFocus = $state(false);

	$effect(() => {
		if (!pendingFoldFocus || expanded || !customizeBtnEl) {
			return;
		}
		pendingFoldFocus = false;
		customizeBtnEl.focus({ preventScroll: true });
	});

	// Escape closes when reopened, or folds back down when expanded in banner.
	$effect(() => {
		if (!shouldShow) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			const shell = shellEl;
			const activeEl = deepActiveElement(document);
			const focusInside = Boolean(shell && containsComposed(shell, activeEl));
			if (!(effectiveBlocking || focusInside)) {
				return;
			}
			if (isReopened) {
				event.preventDefault();
				handleClose();
			} else if (expandedInBanner && !allInOne) {
				event.preventDefault();
				pendingFoldFocus = true;
				expandedInBanner = false;
				selectedTab = null;
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	const openFold = function openFold(
		tab: HeadlessIABPreferenceTab,
		event?: Event
	) {
		selectedTab = tab;
		panelWanted = true;
		pendingPanelFocus = readFocusModality(event);
		void preloadFoldingPanel();
		retryPanel();
		expandedInBanner = true;
		untrack(() => cardEl)?.focus({ preventScroll: true });
	};

	const handleSelectTab = function handleSelectTab(
		tab: HeadlessIABPreferenceTab
	) {
		selectedTab = tab;
	};

	const handleSave = async function handleSave() {
		if (!iabState) {
			return;
		}
		expandedInBanner = false;
		selectedTab = null;
		const state = iabState;
		await saveSessionIABSurface(consent.kernel, consent.runtime.iab, () =>
			state.save()
		);
	};

	const handleAcceptAll = function handleAcceptAll() {
		iabState?.acceptAll();
		return handleSave();
	};

	const handleRejectAll = function handleRejectAll() {
		iabState?.rejectAll();
		return handleSave();
	};

	const actionButtonAttrs = function actionButtonAttrs(
		button: 'reject' | 'accept' | 'customize' | 'save'
	) {
		const look = resolveActionAppearance(
			theme.theme,
			button,
			button === 'save' || button === primaryButton
		);
		return {
			'data-mode': look.mode,
			'data-size': 'small',
			'data-variant': look.variant,
		} as const;
	};

	let hostname = $state<string | undefined>(undefined);
	onMount(() => {
		({ hostname } = window.location);
	});

	const tag = $derived(
		resolveBrandingTag({
			branding: consent.state.branding,
			hostname,
		})
	);
	const rawSecuredBy = $derived(
		(
			consent.state.translations?.translations as
				| { common?: { securedBy?: string } }
				| undefined
		)?.common?.securedBy
	);
	const tagDir = $derived(
		rawSecuredBy
			? getTextDirection(consent.state.translations?.language)
			: 'ltr'
	);

	const bannerCopy = $derived(resolveIABBannerCopy(iabT, summary));

	const rootPart = $derived(
		part(
			'iabConsentBanner',
			theme.theme,
			[surfaceStyles.root, presentation.root, iabStyles.root],
			noStyle,
			className
		)
	);
	const overlayPart = $derived(
		part('iabConsentBannerOverlay', theme.theme, surfaceStyles.scrim, noStyle)
	);
	const shellPart = $derived(
		part(
			undefined,
			theme.theme,
			[surfaceStyles.shell, presentation.shell, iabStyles.shell],
			noStyle
		)
	);
	const cardPart = $derived(
		part(
			'iabConsentBannerCard',
			theme.theme,
			[surfaceStyles.card, presentation.card],
			noStyle
		)
	);
	const headerPart = $derived(
		part(
			'iabConsentBannerHeader',
			theme.theme,
			[surfaceStyles.head, presentation.head],
			noStyle
		)
	);
	const footerPart = $derived(
		part(
			'iabConsentBannerFooter',
			theme.theme,
			[surfaceStyles.footer, presentation.footer],
			noStyle
		)
	);
</script>

{#snippet consentTag()}
	{#if tag}
		<a
			class={[surfaceStyles.tag, presentation.tag].filter(Boolean).join(' ')}
			dir={tagDir}
			href={tag.href}
			target="_blank"
			rel="noreferrer"
		>
			<span>{coreTranslations.common.securedBy}</span>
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

{#snippet foldingBody()}
	{#if wantPanel && FoldingPanel && iabState}
		<FoldingPanel
			{activeTab}
			gutterClassName={presentation.head}
			{iabState}
			{iabT}
			language={activeLanguage}
			{noStyle}
			onReady={() => {
				panelReady = true;
			}}
			onScrollEl={(el) => {
				scrollEl = el;
			}}
			onSelectTab={handleSelectTab}
		/>
	{:else if wantPanel}
		<div class={cx(noStyle, iabStyles.loadingState)}>
			<span>{iabT.common.loading}</span>
		</div>
	{/if}
{/snippet}

{#if shouldShow && iabState}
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
		data-animation={disableAnimation ? 'off' : undefined}
		data-blocking={effectiveBlocking ? 'true' : undefined}
		data-close={showClose ? 'true' : undefined}
		data-edge-style={layout.edgeStyle}
		data-entry={lateEntry && !disableAnimation ? 'late' : undefined}
		data-expanded={expanded ? 'true' : undefined}
		data-flow={layout.flow}
		data-placement={layout.placement}
		data-reopened={isReopened ? 'true' : undefined}
		data-state="open"
		data-testid="iab-consent-banner-root"
		{...{ [SURFACE_ROOT_ATTRIBUTE]: isReopened ? 'dialog' : 'banner' }}
		dir={textDirection}
		tabindex="-1"
	>
		{#if effectiveBlocking}
			<div
				aria-hidden="true"
				class={overlayPart.class}
				style={overlayPart.style}
				data-testid="iab-consent-banner-overlay"
			></div>
		{/if}

		<div
			bind:this={shellEl}
			aria-describedby={effectiveBlocking || isReopened
				? descriptionId
				: undefined}
			aria-labelledby={effectiveBlocking || isReopened ? titleId : undefined}
			aria-modal={effectiveBlocking ? 'true' : undefined}
			class={shellPart.class}
			style={shellPart.style}
			data-testid="iab-consent-banner-shell"
			role={effectiveBlocking || isReopened ? 'dialog' : undefined}
		>
			{#if !allInOne}
				{@render consentTag()}
			{/if}

			<section
				bind:this={cardEl}
				aria-labelledby={effectiveBlocking || isReopened ? undefined : titleId}
				class={cardPart.class}
				style={cardPart.style}
				data-testid="iab-consent-banner-card"
				role={effectiveBlocking || isReopened ? undefined : 'region'}
				tabindex="-1"
			>
				<div
					class={headerPart.class}
					style={headerPart.style}
					data-testid="iab-consent-banner-header"
				>
					<div class={cx(noStyle, iabStyles.titleRow)}>
						<h2
							class={cx(noStyle, surfaceStyles.title)}
							id={titleId}
						>
							{iabT.banner.title}
						</h2>
					</div>

					<p
						class={cx(noStyle, surfaceStyles.description)}
						id={descriptionId}
					>
						{bannerCopy.descriptionBefore}<button
							type="button"
							class={cx(noStyle, iabStyles.inlineLink)}
							data-testid="iab-consent-banner-partners-link"
							onclick={(event) => openFold('vendors', event)}
							onfocus={warm}
							onpointerenter={warm}
						>
							{bannerCopy.partnersLink}
						</button>{bannerCopy.descriptionAfter}
					</p>

					<div
						class={cx(noStyle, iabStyles.previewWrap)}
						inert={expanded}
					>
						<div class={cx(noStyle, iabStyles.previewInner)}>
							<ul class={cx(noStyle, iabStyles.purposeChips)}>
								{#each summary.displayItems as name (name)}
									<li class={cx(noStyle, iabStyles.purposeChip)}>
										{name}
									</li>
								{/each}
								{#if summary.remainingCount > 0}
									<li>
										<button
											type="button"
											class={cx(noStyle, iabStyles.moreChip)}
											onclick={(event) => openFold('purposes', event)}
											onfocus={warm}
											onpointerenter={warm}
										>
											+{summary.remainingCount} more
										</button>
									</li>
								{/if}
							</ul>
							<p class={cx(noStyle, iabStyles.legalNote)}>
								{iabT.banner.legitimateInterestNotice}
								{iabT.banner.scopeServiceSpecific}
							</p>
						</div>
					</div>

					{#if showClose}
						<button
							type="button"
							aria-label={coreTranslations.common.close || 'Close'}
							class={cx(noStyle, surfaceStyles.close)}
							data-testid="iab-consent-banner-close-button"
							onclick={handleClose}
						>
							<Icon
								name="close"
								size={16}
							/>
						</button>
					{/if}
				</div>

				{#if allInOne}
					<div
						class={cx(noStyle, presentation.body)}
						data-testid="iab-consent-banner-expand-panel"
						id={panelId}
					>
						{@render foldingBody()}
						{#if tag}
							<div class={cx(noStyle, presentation.tagSlot)}>
								{@render consentTag()}
							</div>
						{/if}
					</div>
				{:else}
					<div
						bind:this={panelEl}
						class={cx(noStyle, expandStyles.panel)}
						data-open={expanded}
						data-testid="iab-consent-banner-expand-panel"
						id={panelId}
						tabindex="-1"
						inert={!expanded}
					>
						<div class={cx(noStyle, expandStyles.inner)}>
							{@render foldingBody()}
						</div>
					</div>
				{/if}

				<div
					class={footerPart.class}
					style={footerPart.style}
					data-testid="iab-consent-banner-footer"
				>
					<!-- Customize comes first, as on the standard banner, with
					     Reject and Accept together at the far end. With the
					     options open, Save takes the end instead. -->
					{#if !expanded}
						<button
							bind:this={customizeBtnEl}
							type="button"
							aria-controls={panelId}
							aria-expanded={expanded}
							class={cx(noStyle, buttonStyles.button)}
							{...actionButtonAttrs('customize')}
							onclick={(event) => openFold(initialTab ?? 'purposes', event)}
							onfocus={warm}
							onpointerenter={warm}
							data-action="customize"
							data-testid="iab-consent-banner-customize-button"
						>
							{iabT.common.customize}
						</button>
					{/if}

					<div class={cx(noStyle, surfaceStyles.actionGroup)}>
						<button
							type="button"
							class={cx(noStyle, buttonStyles.button)}
							{...actionButtonAttrs('reject')}
							onclick={handleRejectAll}
							disabled={!summary.isReady}
							data-action="reject"
							data-testid="iab-consent-banner-reject-button"
						>
							{iabT.common.rejectAll}
						</button>
						<button
							type="button"
							class={cx(noStyle, buttonStyles.button)}
							{...actionButtonAttrs('accept')}
							onclick={handleAcceptAll}
							disabled={!summary.isReady}
							data-action="accept"
							data-testid="iab-consent-banner-accept-button"
						>
							{iabT.common.acceptAll}
						</button>
					</div>

					{#if expanded}
						<button
							type="button"
							class={cx(noStyle, buttonStyles.button)}
							{...actionButtonAttrs('save')}
							onclick={handleSave}
							disabled={isLoading}
							data-action="save"
							data-testid="iab-consent-dialog-save-button"
						>
							{iabT.common.saveSettings}
						</button>
					{/if}
				</div>
			</section>
		</div>
	</div>
{/if}
