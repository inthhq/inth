import { resolveLayout } from '@inth/sdk-core';
import type {
	ConsentSnapshot,
	PresentationAction,
	ResolvedConsentLayout,
} from '@inth/sdk-core';
import type { ConsentRuntimeIABHandle } from '@inth/sdk-core/runtime';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { StateScope } from '@inth/sdk-core/runtime/fsm';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import {
	resolveIABBannerCopy,
	resolveIABBannerSummary,
} from '@inth/sdk-iab/headless';
import {
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	containsComposed,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
} from '@inth/sdk-ui/primitives/surface';
import type { ScrollFades } from '@inth/sdk-ui/primitives/surface';
import * as bannerSheet from '@inth/sdk-ui/styles/sheets/banner';
import * as cardSheet from '@inth/sdk-ui/styles/sheets/card';
import * as drawerSheet from '@inth/sdk-ui/styles/sheets/drawer';
import * as expandSheet from '@inth/sdk-ui/styles/sheets/expand';
import * as surfaceSheet from '@inth/sdk-ui/styles/sheets/surface';
import {
	mergePolicyAppearanceTheme,
	resolveActionAppearance,
} from '@inth/sdk-ui/theme';
import type { PolicyAppearance } from '@inth/sdk-ui/theme';
import { firstTabbable } from '@inth/sdk-ui/utils';

import type { ConsentUIOptions } from '../consent-client.model';
import { classes as iabGenerated } from '../generated/iab-styles';
import { classes as sharedClasses } from '../generated/styles';
import { classes as bannerStyles } from '../generated/ui/banner';
import { classes as cardStyles } from '../generated/ui/card';
import { classes as drawerStyles } from '../generated/ui/drawer';
import { classes as expandStyles } from '../generated/ui/expand';
import { classes as surfaceStyles } from '../generated/ui/surface';
import { renderBranding } from '../ui/branding';
import { cx, h, svg } from '../ui/h';
import { markLateEntry } from '../ui/mark-late-entry';
import { watchPhoneLayout } from '../ui/parts/watch-phone-layout';
import { resolveActions } from '../ui/render-action-footer';
import { renderLegalLinks } from '../ui/render-legal-links';
import { resolveCopy } from '../ui/resolve-copy';
import type { Surface, SurfaceContext } from '../ui/surface.model';
import { createIABPreferences } from './create-iab-preferences';
import type { IABPreferences } from './create-iab-preferences';
import {
	iabOwnsFirstLayer,
	isIabActive,
	readIabState,
} from './iab-state-source';

/**
 * How long the surface waits for the IAB module to be ready before it
 * shows the load error. The same limit the script tag gives its part files
 * (`PART_LOAD_TIMEOUT_MS`). A vendor list that arrives later still shows.
 */
const IAB_READY_TIMEOUT_MS = 10_000;

const CONTAINER_RESOURCES = {
	banner: {
		classes: bannerStyles as Readonly<Record<string, string>>,
		sheet: bannerSheet,
	},
	card: {
		classes: cardStyles as Readonly<Record<string, string>>,
		sheet: cardSheet,
	},
	drawer: {
		classes: drawerStyles as Readonly<Record<string, string>>,
		sheet: drawerSheet,
	},
} as const;

type IABContainerType = keyof typeof CONTAINER_RESOURCES;

/**
 * Whether the IAB module behind `handle` has its vendor list.
 *
 * - `idle`: before the first watch.
 * - `loading`: waits for `handle` to be ready, up to
 *   {@link IAB_READY_TIMEOUT_MS}. The surface says "Loading".
 * - `ready`: the vendor list is in.
 * - `failed`: the module failed, or was ready without a vendor list. The
 *   surface shows the load error until a vendor list arrives; watching the
 *   same handle again tries once more.
 * - `disposed`: nothing runs.
 */
const readinessMachine = createFSM<
	{ handle: ConsentRuntimeIABHandle | null },
	| { type: 'watch'; handle: ConsentRuntimeIABHandle | null }
	| { type: 'gvl' }
	| { type: 'fail' }
	| { type: 'dispose' },
	Record<'disposed' | 'failed' | 'idle' | 'loading' | 'ready', unknown>
>({
	context: { handle: null },
	initial: 'idle',
	states: {
		disposed: {},
		failed: {
			on: {
				dispose: { target: 'disposed' },
				gvl: { target: 'ready' },
				watch: ({ event }) => ({
					context: { handle: event.handle },
					target: 'loading',
				}),
			},
		},
		idle: {
			on: {
				dispose: { target: 'disposed' },
				watch: ({ event }) => ({
					context: { handle: event.handle },
					target: 'loading',
				}),
			},
		},
		loading: {
			on: {
				dispose: { target: 'disposed' },
				fail: { target: 'failed' },
				gvl: { target: 'ready' },
				watch: ({ context, event }) =>
					event.handle === context.handle
						? undefined
						: { context: { handle: event.handle }, target: 'loading' },
			},
		},
		ready: {
			on: {
				dispose: { target: 'disposed' },
				watch: ({ context, event }) =>
					event.handle === context.handle
						? undefined
						: { context: { handle: event.handle }, target: 'loading' },
			},
		},
	},
});

const closeIcon = (): SVGSVGElement =>
	svg('0 0 24 24', ['M18 6 6 18M6 6l12 12'], {
		fill: 'none',
		height: '16',
		stroke: 'currentColor',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
		'stroke-width': '2',
		width: '16',
	});

/**
 * One unified folding IAB TCF 2.4 surface on the client's existing kernel.
 *
 * Uses the shared Card, Banner and Drawer shell (`consent-surface`,
 * `consent-card` / `consent-banner` / `consent-drawer`, `consent-expand`) plus
 * `iab-surface` for both the initial first-layer prompt (`activeUI === 'banner'`)
 * and reopened preferences (`activeUI === 'dialog'`, `data-reopened="true"`).
 */
// oxlint-disable-next-line max-lines-per-function, max-statements -- Coordinates readiness, folding, focus trapping, and TCF actions for one surface.
export const createIABSurface = (
	ctx: SurfaceContext,
	options: ConsentUIOptions
): Surface => {
	const { client, noStyle, slot } = ctx;
	const iabStyles = iabGenerated.surface;
	const bannerOptions =
		typeof options.banner === 'object' ? options.banner : {};
	const dialogOptions =
		typeof options.dialog === 'object' ? options.dialog : {};
	const {
		loadErrorText = 'Unable to load privacy settings. Reload the page to try again.',
		saveErrorText = 'Unable to save your privacy settings. Try again.',
		moreVendorsText,
	} = options.iab ?? {};
	const css = (...values: (string | undefined)[]): string =>
		noStyle ? '' : cx(...values);
	const animate = !(bannerOptions.disableAnimation ?? ctx.disableAnimation);
	const bannerBlocking = (): boolean | undefined => {
		const prompt = client.presentation?.prompt;
		if (prompt?.blockUntilChoice !== undefined) {
			return undefined;
		}
		const { scrollLock, trapFocus } = bannerOptions;
		return scrollLock === false || trapFocus === false
			? false
			: (scrollLock ?? trapFocus);
	};

	let root: HTMLElement | null = null;
	let shellEl: HTMLElement | null = null;
	let previewWrapEl: HTMLElement | null = null;
	let expandPanelEl: HTMLElement | null = null;
	let expandInnerEl: HTMLElement | null = null;
	let footerEl: HTMLElement | null = null;
	let customizeBtnEl: HTMLButtonElement | null = null;
	let saveBtnEl: HTMLButtonElement | null = null;
	let preferences: IABPreferences | null = null;
	let scrollFades: ScrollFades | undefined;
	let release: (() => void)[] = [];
	/** What had focus before the first surface showed; closing returns focus there. */
	let opener: HTMLElement | null = null;
	let busy = false;
	let saveFailed = false;
	let expandedInBanner = false;
	let activeTab: 'purposes' | 'vendors' = 'purposes';
	let activeGutterClass: string | undefined;
	let activeAllInOne = false;
	let activeReopened = false;
	let activeBlocking = false;
	let status: HTMLElement | null = null;

	let rendered: {
		ui: string;
		phone: boolean;
		snapshot: ConsentSnapshot;
		gvl: ReturnType<typeof readIabState> extends infer S
			? S extends { gvl: infer G } | null
				? G | null | undefined
				: never
			: never;
		phase: 'idle' | 'loading' | 'ready' | 'failed' | 'disposed';
	} | null = null;

	const phase = () =>
		// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
		readiness.getSnapshot().value;

	const holdsFocus = (): boolean => {
		const active = document.activeElement;
		const rootNode = ctx.root.getRootNode();
		return (
			active !== null &&
			(ctx.root.contains(active) ||
				(rootNode instanceof ShadowRoot && active === rootNode.host))
		);
	};

	const focusLeft = (): boolean => {
		const active = document.activeElement;
		if (!active || active === document.body) {
			return true;
		}
		const rootNode = ctx.root.getRootNode();
		return (
			rootNode instanceof ShadowRoot &&
			active === rootNode.host &&
			rootNode.activeElement === null
		);
	};

	let cancelPanelFocus: (() => void) | undefined;

	const clear = (restoreOpener = false): void => {
		const hadFocus = holdsFocus();
		cancelPanelFocus?.();
		cancelPanelFocus = undefined;
		scrollFades?.();
		scrollFades = undefined;
		for (const cleanup of release) {
			cleanup();
		}
		release = [];
		root?.remove();
		root = null;
		shellEl = null;
		activeBlocking = false;
		previewWrapEl = null;
		expandPanelEl = null;
		expandInnerEl = null;
		footerEl = null;
		customizeBtnEl = null;
		saveBtnEl = null;
		preferences = null;
		rendered = null;
		if (restoreOpener && (hadFocus || focusLeft()) && opener?.isConnected) {
			opener.focus({ preventScroll: true });
		}
	};

	const updateFeedback = (): void => {
		if (!root) {
			return;
		}
		root.setAttribute('aria-busy', String(busy));
		for (const control of root.querySelectorAll<HTMLButtonElement>(
			'[data-action]'
		)) {
			control.disabled = busy || phase() !== 'ready';
		}
		if (status) {
			status.textContent = saveFailed ? saveErrorText : '';
			status.hidden = !saveFailed;
		}
	};

	const ensurePreferencesMounted = (): void => {
		if (preferences || phase() !== 'ready' || !expandInnerEl) {
			return;
		}
		preferences = createIABPreferences(
			ctx,
			activeTab,
			activeGutterClass,
			moreVendorsText
		);
		expandInnerEl.append(preferences.tabBarWrap, preferences.scroll);
		scrollFades?.();
		scrollFades = attachScrollFades(preferences.scroll);
	};

	const applyFoldState = (expanded: boolean): void => {
		if (!root) {
			return;
		}
		if (expanded) {
			root.setAttribute('data-expanded', 'true');
			ensurePreferencesMounted();
			preferences?.selectTab(activeTab);
		} else {
			root.removeAttribute('data-expanded');
		}
		if (previewWrapEl) {
			previewWrapEl.inert = expanded;
		}
		if (expandPanelEl && !activeAllInOne) {
			expandPanelEl.setAttribute('data-open', String(expanded));
			expandPanelEl.inert = !expanded;
		}
		if (customizeBtnEl) {
			customizeBtnEl.hidden = expanded;
			customizeBtnEl.setAttribute('aria-expanded', String(expanded));
		}
		if (saveBtnEl) {
			saveBtnEl.hidden = !expanded;
		}
		scrollFades?.update();
	};

	const openFold = (tab: 'purposes' | 'vendors', event?: Event): void => {
		if (busy || phase() !== 'ready') {
			return;
		}
		const modality = readFocusModality(event);
		activeTab = tab;
		expandedInBanner = true;
		applyFoldState(true);
		updateFeedback();
		cancelPanelFocus?.();
		cancelPanelFocus = focusExpandedPanel({
			container: () => (activeAllInOne ? preferences?.scroll : expandPanelEl),
			fallback: () =>
				root?.querySelector<HTMLElement>(
					'[data-testid="iab-consent-banner-card"]'
				),
			isCancelled: () => !root?.isConnected,
			modality,
		});
	};

	const closeFold = (): void => {
		if (activeAllInOne || !expandedInBanner) {
			return;
		}
		expandedInBanner = false;
		applyFoldState(false);
		customizeBtnEl?.focus({ preventScroll: true });
	};

	const perform = async (
		action: PresentationAction,
		event?: Event
	): Promise<void> => {
		if (busy) {
			return;
		}
		if (action === 'customize') {
			openFold('purposes', event);
			return;
		}
		busy = true;
		saveFailed = false;
		updateFeedback();
		const save = {
			accept: client.acceptAll,
			dismiss: client.saveIAB,
			reject: client.rejectAll,
			save: client.saveIAB,
		};
		const result = await save[action]();
		busy = false;
		if (result.ok) {
			expandedInBanner = false;
			activeTab = 'purposes';
		}
		// A backend failure after the choice was recorded leaves the surface
		// closed; the message is only for a surface that came back to retry.
		saveFailed = !result.ok && client.getSnapshot().activeUI !== 'none';
		client.ui?.update();
		updateFeedback();
	};

	const resolveSurfaceLayout = (
		snapshot: ConsentSnapshot,
		reopened: boolean,
		phone: boolean
	): {
		actions: ReturnType<typeof resolveActions>;
		layout: ResolvedConsentLayout & { type: IABContainerType };
	} => {
		const actions = resolveActions(
			snapshot,
			reopened ? 'preferences' : 'prompt',
			client.presentation,
			reopened ? undefined : { blockUntilChoice: bannerBlocking() }
		);
		const raw = resolveLayout({
			blockUntilChoice: actions.blocking,
			container: client.presentation?.prompt?.container,
			edgeStyle: client.presentation?.prompt?.edgeStyle,
			model: 'iab',
			prompt: 'choice',
			viewport: phone ? 'phone' : 'desktop',
		});
		const base = (
			raw.type === 'pill'
				? resolveLayout({
						blockUntilChoice: raw.blocking,
						container: {
							edge: raw.placement === 'pill-top' ? 'top' : 'bottom',
							type: 'banner',
						},
						edgeStyle: 'inset',
						model: 'iab',
						prompt: 'choice',
						viewport: phone ? 'phone' : 'desktop',
					})
				: raw
		) as ResolvedConsentLayout & { type: IABContainerType };
		const blocking = reopened
			? actions.blocking
			: actions.blocking || base.placement === 'card-center';
		return {
			actions,
			layout: blocking === base.blocking ? base : { ...base, blocking },
		};
	};

	const onKeyDown = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape' || event.defaultPrevented || busy || !root) {
			return;
		}
		const activeEl = deepActiveElement(document);
		const focusInside = Boolean(shellEl && containsComposed(shellEl, activeEl));
		if (!(activeBlocking || focusInside)) {
			return;
		}
		if (activeReopened) {
			event.preventDefault();
			client.closeDialog();
			return;
		}
		if (expandedInBanner && !activeAllInOne) {
			event.preventDefault();
			closeFold();
		}
	};

	// oxlint-disable-next-line complexity, max-statements -- Builds the unified folding IAB banner for both initial prompt and reopened settings.
	const build = (
		snapshot: ConsentSnapshot,
		reopened: boolean,
		entering: boolean,
		replacing: boolean,
		phone: boolean
	): void => {
		const { t: all, dir, language } = resolveCopy(snapshot);
		const t = all.iab;
		const { actions, layout } = resolveSurfaceLayout(snapshot, reopened, phone);
		const container = CONTAINER_RESOURCES[layout.type];
		ctx.addSheets?.([surfaceSheet, container.sheet, expandSheet]);

		const allInOne = layout.flow === 'all-in-one';
		const expanded = allInOne || reopened || expandedInBanner;
		activeAllInOne = allInOne;
		activeReopened = reopened;
		activeBlocking = layout.blocking;
		activeGutterClass = container.classes.head;

		const titleId = 'iab-consent-banner-title';
		const descriptionId = 'iab-consent-banner-description';
		const panelId = 'iab-consent-banner-panel';
		const surfaceOptions = reopened ? dialogOptions : bannerOptions;
		const titleText = reopened
			? t.preferenceCenter.title
			: (bannerOptions.title ?? t.banner.title);

		const titleRow = h(
			'div',
			{ class: css(iabStyles.titleRow) },
			h('h2', { class: css(surfaceStyles.title), id: titleId }, titleText)
		);

		const header = slot(
			h(
				'div',
				{
					class: css(surfaceStyles.head, container.classes.head),
					'data-testid': 'iab-consent-banner-header',
				},
				titleRow
			),
			'iabConsentBannerHeader'
		);

		const loadFailed = phase() === 'failed';
		previewWrapEl = null;
		if (phase() !== 'ready') {
			header.append(
				h(
					'p',
					{
						class: css(surfaceStyles.description),
						id: descriptionId,
						role: loadFailed ? 'alert' : 'status',
					},
					loadFailed ? loadErrorText : t.common.loading
				)
			);
		} else if (reopened) {
			header.append(
				h(
					'p',
					{ class: css(surfaceStyles.description), id: descriptionId },
					t.preferenceCenter.description
				)
			);
		} else {
			const summary = resolveIABBannerSummary(readIabState(client, snapshot), {
				maxItems: Number.POSITIVE_INFINITY,
			});
			const bannerCopy = resolveIABBannerCopy(
				t,
				summary,
				bannerOptions.description
			);
			header.append(
				h(
					'p',
					{ class: css(surfaceStyles.description), id: descriptionId },
					bannerCopy.descriptionBefore,
					h(
						'button',
						{
							class: css(iabStyles.inlineLink),
							'data-testid': 'iab-consent-banner-partners-link',
							onclick: (event: Event) => openFold('vendors', event),
							type: 'button',
						},
						bannerCopy.partnersLink
					),
					bannerCopy.descriptionAfter
				)
			);
			const chips = h(
				'ul',
				{ class: css(iabStyles.purposeChips) },
				...summary.displayItems.map((name) =>
					h('li', { class: css(iabStyles.purposeChip) }, name)
				),
				summary.remainingCount > 0
					? h(
							'li',
							{},
							h(
								'button',
								{
									class: css(iabStyles.moreChip),
									onclick: (event: Event) => openFold('purposes', event),
									type: 'button',
								},
								`+${summary.remainingCount} more`
							)
						)
					: null
			);
			previewWrapEl = h(
				'div',
				{ class: css(iabStyles.previewWrap) },
				h(
					'div',
					{ class: css(iabStyles.previewInner) },
					chips,
					h(
						'p',
						{ class: css(iabStyles.legalNote) },
						t.banner.legitimateInterestNotice,
						' ',
						t.banner.scopeServiceSpecific
					)
				)
			);
			previewWrapEl.inert = expanded;
			header.append(previewWrapEl);
		}

		header.append(
			...renderLegalLinks({
				keys:
					reopened && surfaceOptions.legalLinks === undefined
						? bannerOptions.legalLinks
						: surfaceOptions.legalLinks,
				labels: all.legalLinks,
				legalLinks: ctx.legalLinks,
				noStyle,
				opensInNewTab: all.common.opensInNewTab,
				testIdPrefix: 'iab-consent-banner-legal-link',
			})
		);

		if (reopened) {
			header.append(
				h(
					'button',
					{
						'aria-label': all.common.close,
						class: css(surfaceStyles.close),
						'data-testid': 'iab-consent-banner-close-button',
						onclick: () => client.closeDialog(),
						type: 'button',
					},
					closeIcon()
				)
			);
		}

		const branding = renderBranding({
			branding: snapshot.branding,
			className: container.classes.tag,
			opensInNewTab: all.common.opensInNewTab,
			securedBy: all.common.securedBy,
		});

		if (allInOne) {
			expandInnerEl = h('div', { class: css(container.classes.body) });
			expandPanelEl = h(
				'div',
				{
					class: css(container.classes.body),
					'data-testid': 'iab-consent-banner-expand-panel',
					id: panelId,
				},
				expandInnerEl
			);
		} else {
			expandInnerEl = h('div', { class: css(expandStyles.inner) });
			expandPanelEl = h(
				'div',
				{
					class: css(expandStyles.panel),
					'data-open': String(expanded),
					'data-testid': 'iab-consent-banner-expand-panel',
					id: panelId,
					tabindex: '-1',
				},
				expandInnerEl
			);
			expandPanelEl.inert = !expanded;
		}

		status = h('p', {
			class: css(surfaceStyles.description),
			hidden: true,
			role: 'alert',
		});

		const effectiveTheme = mergePolicyAppearanceTheme(
			client.theme,
			snapshot.policy?.appearance as PolicyAppearance | undefined
		);
		const makeButton = (
			action: PresentationAction,
			testId: string,
			label: string,
			isPrimary: boolean
		): HTMLButtonElement => {
			const { mode, variant } = resolveActionAppearance(
				effectiveTheme,
				action,
				isPrimary
			);
			return slot(
				h(
					'button',
					{
						class: css(sharedClasses.button.button),
						'data-action': action,
						'data-mode': noStyle ? undefined : mode,
						'data-size': noStyle ? undefined : 'small',
						'data-testid': testId,
						'data-variant': noStyle ? undefined : variant,
						onclick: (event: Event) => {
							void perform(action, event);
						},
						type: 'button',
					},
					label
				),
				variant === 'primary' ? 'buttonPrimary' : 'buttonSecondary'
			);
		};

		const acceptLabel = reopened
			? t.common.acceptAll
			: (bannerOptions.acceptButtonText ?? t.common.acceptAll);
		const rejectLabel = reopened
			? t.common.rejectAll
			: (bannerOptions.rejectButtonText ?? t.common.rejectAll);
		const customizeLabel =
			bannerOptions.customizeButtonText ?? t.common.customize;

		customizeBtnEl = makeButton(
			'customize',
			'iab-consent-banner-customize-button',
			customizeLabel,
			actions.primaryActions.includes('customize')
		);
		customizeBtnEl.setAttribute('aria-controls', panelId);
		customizeBtnEl.setAttribute('aria-expanded', String(expanded));
		customizeBtnEl.hidden = expanded;

		const rejectBtn = makeButton(
			'reject',
			'iab-consent-banner-reject-button',
			rejectLabel,
			actions.primaryActions.includes('reject')
		);
		const acceptBtn = makeButton(
			'accept',
			'iab-consent-banner-accept-button',
			acceptLabel,
			actions.primaryActions.includes('accept')
		);

		saveBtnEl = makeButton(
			'save',
			'iab-consent-dialog-save-button',
			t.common.saveSettings,
			true
		);
		saveBtnEl.hidden = !expanded;

		const choiceGroup = h(
			'div',
			{
				class: css(surfaceStyles.actionGroup),
				'data-testid': 'iab-consent-banner-footer-group',
			},
			rejectBtn,
			acceptBtn
		);

		footerEl = slot(
			h(
				'div',
				{
					class: css(surfaceStyles.footer, container.classes.footer),
					'data-testid': 'iab-consent-banner-footer',
				},
				customizeBtnEl,
				choiceGroup,
				saveBtnEl
			),
			'iabConsentBannerFooter'
		);

		const isDialog = reopened || layout.blocking;
		const card = slot(
			h(
				'section',
				{
					'aria-labelledby': isDialog ? undefined : titleId,
					class: css(surfaceStyles.card, container.classes.card),
					'data-testid': 'iab-consent-banner-card',
					role: isDialog ? undefined : 'region',
					tabindex: '-1',
				},
				header,
				expandPanelEl,
				status,
				footerEl
			),
			'iabConsentBannerCard'
		);

		const shell = h(
			'div',
			{
				'aria-describedby': isDialog ? descriptionId : undefined,
				'aria-labelledby': isDialog ? titleId : undefined,
				'aria-modal': layout.blocking ? 'true' : undefined,
				class: css(
					surfaceStyles.shell,
					container.classes.shell,
					iabStyles.shell
				),
				'data-testid': 'iab-consent-banner-shell',
				role: isDialog ? 'dialog' : undefined,
			},
			branding,
			card
		);
		shellEl = shell;

		const scrim = layout.blocking
			? slot(
					h('div', {
						'aria-hidden': 'true',
						class: css(surfaceStyles.scrim),
						'data-testid': 'iab-consent-banner-overlay',
						role: 'presentation',
					}),
					'iabConsentBannerOverlay'
				)
			: null;

		root = slot(
			h(
				'div',
				{
					[SURFACE_ROOT_ATTRIBUTE]: reopened ? 'dialog' : 'banner',
					class: css(
						surfaceStyles.root,
						container.classes.root,
						iabStyles.root
					),
					'data-animation': animate ? undefined : 'off',
					'data-blocking': layout.blocking ? 'true' : undefined,
					'data-close': reopened ? 'true' : undefined,
					'data-edge-style': layout.edgeStyle,
					'data-expanded': expanded ? 'true' : undefined,
					'data-flow': layout.flow,
					'data-placement': layout.placement,
					'data-reopened': reopened ? 'true' : undefined,
					'data-state': 'open',
					'data-testid': 'iab-consent-banner-root',
					dir,
					lang: language,
					tabindex: '-1',
				},
				scrim,
				shell
			),
			'iabConsentBanner'
		);

		if (!reopened && entering && animate) {
			markLateEntry([root, scrim]);
		}

		ctx.root.append(root);

		if (expanded) {
			ensurePreferencesMounted();
		}

		document.addEventListener('keydown', onKeyDown);
		release.push(() => document.removeEventListener('keydown', onKeyDown));

		if (layout.blocking) {
			// The trap returns focus to what had it when it started. A rebuild
			// removed what had it, so hand the new trap the surface's opener.
			if (replacing && opener?.isConnected && focusLeft()) {
				opener.focus({ preventScroll: true });
			}
			release.push(
				attachPageBlock(root),
				attachTopLayerTrap(shell, {
					initialFocus:
						reopened && readFocusModality() === 'keyboard'
							? (firstTabbable(card) ?? card)
							: card,
				})
			);
		}
		updateFeedback();
	};

	const phoneLayout = watchPhoneLayout(() => {
		// oxlint-disable-next-line no-use-before-define -- `sync` is declared below and invoked only on viewport media changes.
		sync(client.getSnapshot());
	});

	// oxlint-disable-next-line complexity -- Reconcile policy, readiness, and the active surface without rebuilding focused controls.
	const sync = function sync(snapshot: ConsentSnapshot): void {
		if (phase() === 'disposed') {
			return;
		}
		const ui =
			busy && snapshot.activeUI === 'none' && rendered
				? rendered.ui
				: snapshot.activeUI;
		if (
			!isIabActive(snapshot) ||
			!ui ||
			ui === 'none' ||
			(ui === 'banner' &&
				(options.banner === false ||
					!iabOwnsFirstLayer(snapshot, readIabState(client, snapshot)))) ||
			(ui === 'dialog' && options.dialog === false)
		) {
			expandedInBanner = false;
			activeTab = 'purposes';
			clear(true);
			opener = null;
			return;
		}
		const iabState = readIabState(client, snapshot);
		const phone = phoneLayout.matches();
		if (
			rendered &&
			rendered.ui === ui &&
			rendered.phone === phone &&
			rendered.phase === phase() &&
			rendered.gvl === iabState?.gvl &&
			rendered.snapshot.translations === snapshot.translations &&
			rendered.snapshot.wording === snapshot.wording &&
			rendered.snapshot.policy === snapshot.policy &&
			rendered.snapshot.policyRule === snapshot.policyRule &&
			rendered.snapshot.branding === snapshot.branding &&
			rendered.snapshot.experiment === snapshot.experiment
		) {
			preferences?.sync(snapshot);
			return;
		}
		const entering = rendered?.ui !== ui;
		const replacing = rendered !== null;
		const active = document.activeElement;
		if (active instanceof HTMLElement && !(focusLeft() || holdsFocus())) {
			opener = active;
		}
		clear(false);
		build(snapshot, ui === 'dialog', entering, replacing, phone);
		rendered = {
			gvl: iabState?.gvl,
			phase: phase(),
			phone,
			snapshot,
			ui,
		};
	};

	const hasGvl = (): boolean =>
		Boolean(readIabState(client, client.getSnapshot())?.gvl);

	const watchStore = (
		handle: ConsentRuntimeIABHandle | null,
		scope: StateScope
	): void => {
		const unsubscribe = handle?.subscribe?.(() => {
			if (hasGvl()) {
				// oxlint-disable-next-line no-use-before-define -- The runner is created below; this runs after.
				readiness.send({ type: 'gvl' });
			}
			sync(client.getSnapshot());
		});
		if (unsubscribe) {
			scope.onExit(unsubscribe);
		}
		sync(client.getSnapshot());
	};

	const readiness = runFSM(readinessMachine, {
		failed: ({ context }, scope) => watchStore(context.handle, scope),
		loading: ({ context: { handle } }, scope) => {
			watchStore(handle, scope);
			if (!(handle && scope.active)) {
				return;
			}
			scope.setTimeout(() => {
				readiness.send({ type: 'fail' });
			}, IAB_READY_TIMEOUT_MS);
			const wait = async (): Promise<void> => {
				try {
					await handle.whenReady?.();
				} catch {
					if (scope.active) {
						readiness.send({ type: 'fail' });
					}
					return;
				}
				// Ready without a vendor list cannot show one: that is a failure.
				if (scope.active) {
					readiness.send({ type: hasGvl() ? 'gvl' : 'fail' });
				}
			};
			void wait();
		},
		ready: ({ context }, scope) => watchStore(context.handle, scope),
	});

	const watch = (): void => {
		readiness.send({ handle: client.runtime.iab, type: 'watch' });
	};
	const unsubscribe = client.runtime.subscribe(watch);
	watch();

	return {
		destroy: () => {
			readiness.send({ type: 'dispose' });
			unsubscribe();
			phoneLayout.stop();
			clear(false);
			opener = null;
		},
		sync,
	};
};
