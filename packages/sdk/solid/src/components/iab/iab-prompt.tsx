import { resolveLayout } from '@inth/sdk/engine';
import type {
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentPresentation,
	Model,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import { resolveIABBannerCopy } from '@inth/sdk/iab/headless';
import type { HeadlessIABPreferenceTab } from '@inth/sdk/iab/headless';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { isSessionIABPolicy } from '@inth/sdk/session';
import {
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	containsComposed,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { FocusModality } from '@inth/sdk/ui/primitives/surface';
import bannerPresentation from '@inth/sdk/ui/styles/components/consent-banner';
import cardPresentation from '@inth/sdk/ui/styles/components/consent-card';
import drawerPresentation from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as iabFirstPaintSheet from '@inth/sdk/ui/styles/sheets/iab-first-paint';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
import {
	createEffect,
	createMemo,
	createSignal,
	createUniqueId,
	For,
	Show,
} from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentTextDirection } from '../../component-hooks/use-consent-text-direction';
import { useTranslations } from '../../component-hooks/use-translations';
import { useConsentContext } from '../../context';
import { ConsentTrackingContext } from '../../context/consent-tracking-context';
import { LocalThemeContext } from '../../context/theme-context';
import type { ThemeContextValue } from '../../context/theme-context';
import {
	useBranding,
	useResolvedPresentation,
	useSessionSurface,
} from '../../hooks';
import { useComponentConfig } from '../../hooks/use-component-config';
import { useFocusBlocking } from '../../hooks/use-focus-blocking';
import { useTheme } from '../../hooks/use-theme';
import { ariaBoolean } from '../../primitives/dom-props';
import type { SessionSurface } from '../../runtime/session-surface';
import { ConsentButton } from '../button';
import { CloseIcon } from '../icons/close-icon';
import { usePhoneLayout } from '../parts/use-phone-layout';
import { SurfaceStyles } from '../prompt/surface-styles';
import type { SurfaceStyleSheet } from '../prompt/surface-styles';
import { ConsentTag } from '../tag';
import { useIABClasses } from './iab-classes';
import { IABFoldingPanel } from './iab-folding-panel';
import { useHeadlessIABConsentUI } from './use-headless-iab-consent-ui';
import { useIABPreferenceTab } from './use-iab-preference-tab';
import { useIABTranslations } from './use-iab-translations';

const DEFAULT_MODELS: Model[] = ['iab'];

/** Where focus goes when the reopened settings close and their opener is gone. */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const CUSTOMIZE_BUTTON = '[data-testid="iab-consent-banner-customize-button"]';

const CONTAINER_PRESENTATION = {
	banner: bannerPresentation as Readonly<Record<string, string>>,
	card: cardPresentation as Readonly<Record<string, string>>,
	drawer: drawerPresentation as Readonly<Record<string, string>>,
} as const;

type IABContainerType = keyof typeof CONTAINER_PRESENTATION;

/**
 * The stylesheets each container needs, in cascade order: the tokens, the
 * button rules, the shell, the container's rules, then the IAB rules.
 */
const CONTAINER_SHEETS: Record<IABContainerType, readonly SurfaceStyleSheet[]> =
	{
		banner: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			bannerSheet,
			iabFirstPaintSheet,
		],
		card: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			cardSheet,
			iabFirstPaintSheet,
		],
		drawer: [
			tokensSheet,
			buttonSheet,
			surfaceSheet,
			drawerSheet,
			iabFirstPaintSheet,
		],
	};
type IABLayout = ResolvedConsentLayout & { type: IABContainerType };

interface BannerLayoutInput {
	blockUntilChoice: boolean | undefined;
	container: ConsentContainer | undefined;
	edgeStyle: ConsentEdgeStyle | undefined;
	phone: boolean;
	policyBannerBlocking: boolean;
	presentation: ConsentPresentation | undefined;
	sessionLayout: SessionSurface['layout'];
}

const resolveBaseBannerLayout = function resolveBaseBannerLayout(
	input: BannerLayoutInput
): IABLayout {
	const viewport = input.phone ? 'phone' : 'desktop';
	const explicit =
		input.container !== undefined || input.edgeStyle !== undefined;
	if (input.sessionLayout && !explicit) {
		const picked = input.phone
			? input.sessionLayout.phone
			: input.sessionLayout.desktop;
		if (picked.type !== 'pill') {
			return picked as IABLayout;
		}
		// The IAB surface has no pill: it sits as an inset bar on that edge.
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
		}) as IABLayout;
	}
	return resolveLayout({
		blockUntilChoice:
			input.blockUntilChoice ??
			input.presentation?.prompt?.blockUntilChoice ??
			input.policyBannerBlocking,
		container: input.container ?? input.presentation?.prompt?.container,
		edgeStyle: input.edgeStyle ?? input.presentation?.prompt?.edgeStyle,
		model: 'iab',
		prompt: 'choice',
		viewport,
	}) as IABLayout;
};

/**
 * The banner's container, placement and blocking. An explicit
 * `presentation.prompt.blockUntilChoice` decides the blocking; then the
 * `blockUntilChoice` prop, which a centered Card overrides; then the
 * container's own and the policy's.
 */
const resolveBannerLayout = function resolveBannerLayout(
	input: BannerLayoutInput
): IABLayout {
	const base = resolveBaseBannerLayout(input);
	const fromPresentation = input.presentation?.prompt?.blockUntilChoice;
	let blocking = fromPresentation;
	if (blocking === undefined) {
		blocking =
			input.blockUntilChoice === undefined
				? base.blocking || input.policyBannerBlocking
				: input.blockUntilChoice || base.placement === 'card-center';
	}
	return blocking === base.blocking ? base : { ...base, blocking };
};

/** Props for {@link IABConsentBanner}. */
export interface IABConsentBannerProps {
	/**
	 * When true, removes all default styling from the component.
	 * @default false
	 */
	noStyle?: boolean;

	/**
	 * When true, disables entrance/exit animations.
	 * @default false
	 */
	disableAnimation?: boolean;

	/**
	 * When true, locks page scroll when the banner is visible.
	 * @default false
	 */
	scrollLock?: boolean;

	/**
	 * When true, traps keyboard focus within the banner.
	 * @default false
	 */
	trapFocus?: boolean;

	/**
	 * Specifies which button should be highlighted as primary.
	 * @default 'customize'
	 */
	primaryButton?: 'reject' | 'accept' | 'customize';

	/**
	 * Which preference-centre tab to open on when expanded or reopened.
	 * @default 'purposes'
	 */
	initialTab?: HeadlessIABPreferenceTab;

	/**
	 * Which consent models this banner responds to.
	 * @default ['iab']
	 */
	models?: Model[];

	/**
	 * Override the UI source identifier sent with consent API calls.
	 * @default 'iab_banner'
	 */
	uiSource?: string;

	/**
	 * A Card, Banner or Drawer, and where it sits.
	 * Ignored when the policies session supplies its own container layout.
	 */
	container?: ConsentContainer;

	/**
	 * `inset` floats a Banner or Drawer off the viewport edges; `flush`
	 * pins it to them. A Card is always inset.
	 */
	edgeStyle?: ConsentEdgeStyle;

	/**
	 * Block the page until the visitor makes a choice: backdrop, scroll lock,
	 * focus trap and no outside dismissal.
	 */
	blockUntilChoice?: boolean;
}

/**
 * IAB TCF 2.4 compliant folding consent surface.
 *
 * It uses the same Card, Banner and Drawer shell as the standard banner
 * and unfolds the TCF 2.4 Purposes and Vendors preference centre in place.
 * Setting the active UI to `dialog`, as `useSetActiveUI()('dialog')` or
 * `useHeadlessIABConsentUI().openDialog()` do, reopens the same surface
 * already expanded, with a close control.
 *
 * It renders nothing unless the provider has `iab` set and the visitor's
 * policy enables the `iab-tcf` adapter.
 *
 * @throws {Error} When rendered outside an `InthProvider`.
 * @example
 * ```tsx
 * <InthProvider options={{ projectUrl, iab: {} }}>
 * 	<IABConsentBanner />
 * </InthProvider>
 * ```
 */
// oxlint-disable-next-line complexity -- One surface: layout, folding state, focus and the IAB disclosures.
export const IABConsentBanner: Component<IABConsentBannerProps> = (props) => {
	const context = useConsentContext();
	const ui = useHeadlessIABConsentUI();
	const iabT = useIABTranslations();
	const translations = useTranslations();
	const presentation = useResolvedPresentation();
	const surface = useSessionSurface();
	const phone = usePhoneLayout();
	const branding = useBranding();
	const textDirection = useConsentTextDirection();
	const preferenceTab = useIABPreferenceTab();
	const theme = useTheme();

	const focusOptions = () => ({
		scrollLock: props.scrollLock,
		trapFocus: props.trapFocus,
	});
	const legacyBannerBlocking = useFocusBlocking('prompt', focusOptions);
	const legacyDialogBlocking = useFocusBlocking('preferences', focusOptions);
	const policyBannerBlocking = createMemo(() =>
		Boolean(
			presentation()?.prompt?.blockUntilChoice ??
			props.blockUntilChoice ??
			legacyBannerBlocking() ??
			surface()?.blocking
		)
	);
	const policyDialogBlocking = createMemo(
		() =>
			presentation()?.preferences?.blocking ?? legacyDialogBlocking() ?? true
	);

	const layout = createMemo(() =>
		resolveBannerLayout({
			blockUntilChoice: props.blockUntilChoice,
			container: props.container,
			edgeStyle: props.edgeStyle,
			phone: phone(),
			policyBannerBlocking: policyBannerBlocking(),
			presentation: presentation(),
			sessionLayout: surface()?.layout ?? null,
		})
	);
	const styles = () => CONTAINER_PRESENTATION[layout().type];
	const allInOne = () => layout().flow === 'all-in-one';

	const isReopened = createMemo(() => ui.activeUI() === 'dialog');
	const effectiveBlocking = createMemo(() =>
		isReopened() ? policyDialogBlocking() : layout().blocking
	);
	const config = useComponentConfig(() => ({
		disableAnimation: props.disableAnimation,
		noStyle: props.noStyle,
	}));
	const noStyle = () => config().noStyle;
	const classes = useIABClasses(noStyle);

	const shouldShow = createMemo(() => {
		const state = context.iabState();
		const snapshot = context.snapshot();
		if (
			!(
				state?.enabled &&
				isSessionIABPolicy(snapshot) &&
				(props.models ?? DEFAULT_MODELS).includes('iab')
			)
		) {
			return false;
		}
		return (
			isReopened() ||
			(ui.activeUI() === 'banner' &&
				ui.banner().isReady &&
				(snapshot.firstLayer === 'choice' || state.askAgain === true))
		);
	});
	// Whether the banner is open, and whether it opened after the page had
	// painted. A banner open at setup is part of the first paint.
	const visibility = createMemo<{ open: boolean; late: boolean }>(
		(previous) => {
			const open = shouldShow();
			if (!open) {
				return { late: false, open };
			}
			if (previous && !previous.open) {
				return { late: isLateEntry(), open };
			}
			return { late: previous?.late ?? false, open };
		}
	);

	const [expandedInBanner, setExpandedInBanner] = createSignal(false);
	const [selectedTab, setSelectedTab] =
		createSignal<HeadlessIABPreferenceTab | null>(null);
	// Written from the panel's `ref` and when the panel is disposed.
	const [scrollElement, setScrollElement] = createSignal<HTMLElement | null>(
		null,
		{ ownedWrite: true }
	);
	const expanded = createMemo(
		() => allInOne() || isReopened() || expandedInBanner()
	);
	// The panel stays mounted once it has opened, so folding keeps its state.
	const panelWanted = createMemo<boolean>(
		(previous) => previous === true || (expanded() && shouldShow())
	);
	const activeTab = createMemo<HeadlessIABPreferenceTab>(
		() =>
			selectedTab() ??
			(isReopened() ? preferenceTab.requested() : null) ??
			props.initialTab ??
			'purposes'
	);

	let rootElement: HTMLElement | undefined;
	let shellElement: HTMLElement | undefined;
	let cardElement: HTMLElement | undefined;
	let panelElement: HTMLElement | undefined;
	let pendingPanelFocus: FocusModality | null = null;
	let pendingFoldFocus = false;
	let settingsOpener: Element | null = null;
	let wasReopened = false;

	const fold = (): void => {
		setExpandedInBanner(false);
		setSelectedTab(null);
	};

	// Reopened settings start on the requested tab, not the banner's last.
	createEffect(
		() => [isReopened(), preferenceTab.version()],
		() => fold(),
		{ defer: true }
	);

	// Declared before the trap below, which moves focus: this one has to
	// read the opener first.
	createEffect(
		() => ({ reopened: isReopened(), visible: visibility().open }),
		({ reopened, visible }) => {
			if (reopened && !wasReopened) {
				settingsOpener = deepActiveElement(document);
				pendingPanelFocus = readFocusModality();
			} else if (!reopened && wasReopened) {
				const opener = settingsOpener;
				settingsOpener = null;
				const active = deepActiveElement(document);
				const lost =
					active === null ||
					active === document.body ||
					Boolean(rootElement?.contains(active));
				if (lost && visible) {
					cardElement?.focus({ preventScroll: true });
				} else if (lost) {
					restoreFocus({ fallbacks: RETURN_TARGETS, opener });
				}
			}
			wasReopened = reopened;
		}
	);

	createEffect(
		() => visibility().open && effectiveBlocking(),
		(blocking) => {
			const root = rootElement;
			const shell = shellElement;
			if (!(blocking && root && shell)) {
				return;
			}
			const previousFocus = deepActiveElement(document);
			const release = attachPageBlock(root);
			const untrap = attachTopLayerTrap(shell, {
				initialFocus: cardElement ?? 'first-tabbable',
				returnFocus: () =>
					previousFocus instanceof HTMLElement &&
					previousFocus.isConnected &&
					!root.contains(previousFocus)
						? previousFocus
						: null,
			});
			return () => {
				release();
				untrap();
			};
		}
	);

	createEffect(
		() => ({
			inScroll: allInOne(),
			scroll: expanded() && visibility().open ? scrollElement() : null,
		}),
		({ inScroll, scroll }) => {
			if (!scroll) {
				return;
			}
			const detachFades = attachScrollFades(scroll);
			const modality = pendingPanelFocus;
			pendingPanelFocus = null;
			const cancelFocus = modality
				? focusExpandedPanel({
						container: () => (inScroll ? scroll : panelElement),
						fallback: () => cardElement,
						modality,
					})
				: undefined;
			return () => {
				detachFades();
				cancelFocus?.();
			};
		}
	);

	// Escape closes reopened settings, or folds an expanded first layer back
	// down and returns focus to Customize.
	createEffect(
		() => visibility().open,
		(open) => {
			if (!open) {
				fold();
				return;
			}
			const onKeyDown = (event: KeyboardEvent): void => {
				if (event.key !== 'Escape' || event.defaultPrevented) {
					return;
				}
				const focusInside = Boolean(
					shellElement &&
					containsComposed(shellElement, deepActiveElement(document))
				);
				if (!(effectiveBlocking() || focusInside)) {
					return;
				}
				if (isReopened()) {
					event.preventDefault();
					fold();
					ui.closeUI();
				} else if (expandedInBanner() && !allInOne()) {
					event.preventDefault();
					pendingFoldFocus = true;
					fold();
				}
			};
			document.addEventListener('keydown', onKeyDown);
			return () => document.removeEventListener('keydown', onKeyDown);
		}
	);

	createEffect(
		() => expanded(),
		(isExpanded) => {
			if (pendingFoldFocus && !isExpanded) {
				pendingFoldFocus = false;
				rootElement
					?.querySelector<HTMLElement>(CUSTOMIZE_BUTTON)
					?.focus({ preventScroll: true });
			}
		}
	);

	const openFold = (tab: HeadlessIABPreferenceTab, event?: Event): void => {
		pendingPanelFocus = readFocusModality(event);
		setSelectedTab(tab);
		setExpandedInBanner(true);
		cardElement?.focus({ preventScroll: true });
	};
	const close = (): void => {
		fold();
		ui.closeUI();
	};
	const choose = (kind: 'accept' | 'reject'): void => {
		const reopened = isReopened();
		fold();
		void (reopened
			? ui.performDialogAction(kind)
			: ui.performBannerAction(kind));
	};
	const save = (): void => {
		fold();
		void ui.performDialogAction('customize');
	};

	const idPrefix = createUniqueId().replaceAll(/[^\w-]/gu, '');
	const titleId = `inth-iab-${idPrefix}-title`;
	const descriptionId = `inth-iab-${idPrefix}-description`;
	const panelId = `inth-iab-${idPrefix}-panel`;
	const isDialog = () => isReopened() || effectiveBlocking();
	const bannerCopy = createMemo(() =>
		resolveIABBannerCopy(iabT(), ui.banner())
	);
	const footerSlot = () => ({
		...classes.slot('iab-banner.footer', surfaceStyles.footer, styles().footer),
		...classes.slot('iab-banner.actions'),
	});

	// The buttons take their look as the standard banner's do: from the
	// theme, then from which one leads. Save leads once the options are open.
	const lookOf = (action: 'reject' | 'accept' | 'customize' | 'save') =>
		resolveActionAppearance(
			theme().theme,
			action,
			action === 'save' || action === (props.primaryButton ?? 'customize')
		);

	const localTheme = createMemo<ThemeContextValue>(() => ({
		disableAnimation: config().disableAnimation,
		noStyle: noStyle(),
		scrollLock: effectiveBlocking(),
		trapFocus: effectiveBlocking(),
	}));
	const tracking = {
		get uiSource() {
			return isReopened() ? 'iab_dialog' : (props.uiSource ?? 'iab_banner');
		},
	};

	const tag = () => (
		<Show when={branding() !== 'none'}>
			<ConsentTag class={styles().tag} />
		</Show>
	);
	const panel = () => (
		<Show when={panelWanted()}>
			<IABFoldingPanel
				activeTab={activeTab()}
				gutterClass={styles().head}
				noStyle={noStyle()}
				onSelectTab={setSelectedTab}
				onScrollElement={setScrollElement}
			/>
		</Show>
	);

	return (
		<ConsentTrackingContext value={tracking}>
			<LocalThemeContext value={localTheme}>
				<Show when={visibility().open}>
					<SurfaceStyles
						keepBranding
						sheets={CONTAINER_SHEETS[layout().type]}
						noStyle={noStyle()}
					/>
					<div
						{...classes.slot(
							'iab-banner.root',
							surfaceStyles.root,
							styles().root,
							iabStyles.root
						)}
						data-animation={config().disableAnimation ? 'off' : undefined}
						data-blocking={effectiveBlocking() ? 'true' : undefined}
						data-close={
							isReopened() || surface()?.banner?.close ? 'true' : undefined
						}
						data-edge-style={layout().edgeStyle}
						data-entry={
							visibility().late && !config().disableAnimation
								? 'late'
								: undefined
						}
						data-expanded={expanded() ? 'true' : undefined}
						data-flow={layout().flow}
						data-placement={layout().placement}
						data-reopened={isReopened() ? 'true' : undefined}
						data-state="open"
						data-testid="iab-consent-banner-root"
						dir={textDirection()}
						ref={(element) => {
							rootElement = element;
						}}
						{...{
							[SURFACE_ROOT_ATTRIBUTE]: isReopened() ? 'dialog' : 'banner',
						}}
						tabindex={-1}
					>
						<Show when={effectiveBlocking()}>
							<div
								{...classes.slot('iab-banner.overlay', surfaceStyles.scrim)}
								aria-hidden="true"
								data-testid="iab-consent-banner-overlay"
							/>
						</Show>

						<div
							{...classes.slot(
								'iab-banner.cardShell',
								surfaceStyles.shell,
								styles().shell,
								iabStyles.shell
							)}
							aria-describedby={isDialog() ? descriptionId : undefined}
							aria-labelledby={isDialog() ? titleId : undefined}
							aria-modal={effectiveBlocking() ? 'true' : undefined}
							data-testid="iab-consent-banner-shell"
							ref={(element) => {
								shellElement = element;
							}}
							role={isDialog() ? 'dialog' : undefined}
						>
							{tag()}

							<section
								{...classes.slot(
									'iab-banner.card',
									surfaceStyles.card,
									styles().card
								)}
								aria-labelledby={isDialog() ? undefined : titleId}
								data-testid="iab-consent-banner-card"
								ref={(element) => {
									cardElement = element;
								}}
								role={isDialog() ? undefined : 'region'}
								tabindex={-1}
							>
								<div
									{...classes.slot(
										'iab-banner.header',
										surfaceStyles.head,
										styles().head
									)}
									data-testid="iab-consent-banner-header"
								>
									<div class={classes.cls(iabStyles.titleRow)}>
										<h2
											{...classes.slot('iab-banner.title', surfaceStyles.title)}
											id={titleId}
										>
											{iabT().banner.title}
										</h2>
									</div>

									<p
										{...classes.slot(
											'iab-banner.description',
											surfaceStyles.description
										)}
										id={descriptionId}
									>
										<Show
											when={ui.banner().isReady}
											fallback={iabT().preferenceCenter.description}
										>
											{bannerCopy().descriptionBefore}
											<button
												{...classes.slot(
													'iab-banner.partnersLink',
													iabStyles.inlineLink
												)}
												data-testid="iab-consent-banner-partners-link"
												onClick={(event) => openFold('vendors', event)}
												type="button"
											>
												{bannerCopy().partnersLink}
											</button>
											{bannerCopy().descriptionAfter}
										</Show>
									</p>

									<div
										class={classes.cls(iabStyles.previewWrap)}
										inert={expanded()}
									>
										<div class={classes.cls(iabStyles.previewInner)}>
											<ul
												{...classes.slot(
													'iab-banner.purposeList',
													iabStyles.purposeChips
												)}
											>
												<For each={ui.banner().displayItems}>
													{(name) => (
														<li class={classes.cls(iabStyles.purposeChip)}>
															{name}
														</li>
													)}
												</For>
												<Show when={ui.banner().remainingCount > 0}>
													<li>
														<button
															{...classes.slot(
																'iab-banner.purposeMore',
																iabStyles.moreChip
															)}
															onClick={(event) => openFold('purposes', event)}
															type="button"
														>
															{`+${ui.banner().remainingCount} more`}
														</button>
													</li>
												</Show>
											</ul>
											<p
												{...classes.slot(
													'iab-banner.legitimateInterestNotice',
													iabStyles.legalNote
												)}
											>
												{`${iabT().banner.legitimateInterestNotice} ${iabT().banner.scopeServiceSpecific}`}
											</p>
										</div>
									</div>

									<Show when={isReopened() || surface()?.banner?.close}>
										<button
											aria-label={translations().common.close ?? 'Close'}
											class={classes.cls(surfaceStyles.close)}
											data-testid="iab-consent-banner-close-button"
											onClick={close}
											type="button"
										>
											<CloseIcon />
										</button>
									</Show>
								</div>

								<Show
									when={allInOne()}
									fallback={
										<div
											class={classes.cls(expandStyles.panel)}
											data-open={ariaBoolean(expanded())}
											data-testid="iab-consent-banner-expand-panel"
											id={panelId}
											inert={!expanded()}
											ref={(element) => {
												panelElement = element;
											}}
											tabindex={-1}
										>
											<div class={classes.cls(expandStyles.inner)}>
												{panel()}
											</div>
										</div>
									}
								>
									<div
										class={classes.cls(styles().body)}
										data-testid="iab-consent-banner-expand-panel"
										id={panelId}
									>
										{panel()}
									</div>
								</Show>

								<div
									{...footerSlot()}
									data-testid="iab-consent-banner-footer"
								>
									{/* Customize comes first, as on the standard banner, with
									    Reject and Accept together at the far end. With the
									    options open, Save takes the end instead. */}
									<Show when={!expanded()}>
										<ConsentButton
											aria-controls={panelId}
											aria-expanded="false"
											data-action="customize"
											data-testid="iab-consent-banner-customize-button"
											mode={lookOf('customize').mode}
											noStyle={noStyle()}
											onClick={(event) =>
												openFold(props.initialTab ?? 'purposes', event)
											}
											variant={lookOf('customize').variant}
										>
											{iabT().common.customize}
										</ConsentButton>
									</Show>

									<div
										{...classes.slot(
											'iab-banner.actionGroup',
											surfaceStyles.actionGroup
										)}
									>
										<ConsentButton
											data-action="reject"
											data-testid="iab-consent-banner-reject-button"
											disabled={!ui.banner().isReady}
											mode={lookOf('reject').mode}
											noStyle={noStyle()}
											onClick={() => choose('reject')}
											variant={lookOf('reject').variant}
										>
											{iabT().common.rejectAll}
										</ConsentButton>
										<ConsentButton
											data-action="accept"
											data-testid="iab-consent-banner-accept-button"
											disabled={!ui.banner().isReady}
											mode={lookOf('accept').mode}
											noStyle={noStyle()}
											onClick={() => choose('accept')}
											variant={lookOf('accept').variant}
										>
											{iabT().common.acceptAll}
										</ConsentButton>
									</div>

									<Show when={expanded()}>
										<ConsentButton
											data-action="save"
											data-testid="iab-consent-dialog-save-button"
											disabled={!context.iabState()?.gvl}
											mode={lookOf('save').mode}
											noStyle={noStyle()}
											onClick={save}
											variant={lookOf('save').variant}
										>
											{iabT().common.saveSettings}
										</ConsentButton>
									</Show>
								</div>
							</section>
						</div>
					</div>
				</Show>
			</LocalThemeContext>
		</ConsentTrackingContext>
	);
};
