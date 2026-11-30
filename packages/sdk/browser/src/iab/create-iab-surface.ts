import type { ConsentSnapshot, PresentationAction } from '@inth/sdk-core';
import type { ConsentRuntimeIABHandle } from '@inth/sdk-core/runtime';
import { createFSM, runFSM } from '@inth/sdk-core/runtime/fsm';
import type { StateScope } from '@inth/sdk-core/runtime/fsm';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import {
	resolveIABBannerCopy,
	resolveIABBannerSummary,
} from '@inth/sdk-iab/headless';
import { mergePolicyAppearanceTheme } from '@inth/sdk-ui/theme';
import type { PolicyAppearance } from '@inth/sdk-ui/theme';
import { setupFocusTrap, setupScrollLock } from '@inth/sdk-ui/utils';

import type { ConsentUIOptions } from '../consent-client.model';
import { classes } from '../generated/iab-styles';
import { renderBranding } from '../ui/branding';
import { cx, h } from '../ui/h';
import { markLateEntry, supportsStartingStyle } from '../ui/mark-late-entry';
import { renderActionFooter, resolveActions } from '../ui/render-action-footer';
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
 *
 * Each state ends when `handle` changes, so a wait for an older handle, or
 * one a retry replaced, can no longer change the phase.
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
				// The same handle again retries; `whenReady()` sets up again.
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

/** One IAB banner/dialog lifecycle on the client's existing kernel. */
export const createIABSurface = (
	ctx: SurfaceContext,
	options: ConsentUIOptions
): Surface => {
	const { client, noStyle, slot } = ctx;
	const bannerOptions =
		typeof options.banner === 'object' ? options.banner : {};
	const dialogOptions =
		typeof options.dialog === 'object' ? options.dialog : {};
	const {
		loadErrorText = 'Unable to load privacy settings. Reload the page to try again.',
		saveErrorText = 'Unable to save your privacy settings. Try again.',
		moreVendorsText,
	} = options.iab ?? {};
	const css = (...values: string[]): string => (noStyle ? '' : cx(...values));
	const animate = !(bannerOptions.disableAnimation ?? ctx.disableAnimation);
	/**
	 * The blocking the banner's `scrollLock` and `trapFocus` ask for, as
	 * React's IAB banner reads them: an explicit
	 * `presentation.prompt.blockUntilChoice` wins over both, and `false` in
	 * either turns blocking off.
	 */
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
	let overlay: HTMLElement | null = null;
	let preferences: IABPreferences | null = null;
	let release: (() => void)[] = [];
	/** What had focus before the first surface showed; a rebuild returns focus there. */
	let opener: HTMLElement | null = null;
	let busy = false;
	let saveFailed = false;
	let vendorsFirst = false;
	let rendered: {
		ui: string;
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
	let status: HTMLElement | null = null;
	const clear = (): void => {
		for (const cleanup of release) {
			cleanup();
		}
		release = [];
		root?.remove();
		overlay?.remove();
		root = null;
		overlay = null;
		preferences = null;
		rendered = null;
	};
	/** Whether focus is in a surface this mount shows. */
	const holdsFocus = (): boolean => {
		const active = document.activeElement;
		const rootNode = ctx.root.getRootNode();
		return (
			active !== null &&
			(ctx.root.contains(active) ||
				(rootNode instanceof ShadowRoot && active === rootNode.host))
		);
	};
	/** Whether focus went with a surface a rebuild removed. */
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
	const perform = async (action: PresentationAction): Promise<void> => {
		if (busy) {
			return;
		}
		if (action === 'customize') {
			vendorsFirst = false;
			client.openDialog();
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
		// A backend failure after the choice was recorded leaves the surface
		// closed; the message is only for a surface that came back to retry.
		saveFailed = !result.ok && client.getSnapshot().activeUI !== 'none';
		client.ui?.update();
		updateFeedback();
	};
	// oxlint-disable-next-line complexity -- Banner and dialog share one lifecycle with per-surface copy, layout, and policy constraints.
	const build = (
		snapshot: ConsentSnapshot,
		dialog: boolean,
		entering: boolean,
		replacing: boolean
	): void => {
		const { t: all, dir, language } = resolveCopy(snapshot);
		const t = all.iab;
		const styles = dialog ? classes.dialog : classes.banner;
		const actions = resolveActions(
			snapshot,
			dialog ? 'preferences' : 'prompt',
			client.presentation,
			dialog ? undefined : { blockUntilChoice: bannerBlocking() }
		);
		const prefix = dialog ? 'iab-consent-dialog' : 'iab-consent-banner';
		const surfaceOptions = dialog ? dialogOptions : bannerOptions;
		const title = dialog
			? t.preferenceCenter.title
			: (bannerOptions.title ?? t.banner.title);
		const content = slot(
			h('div', {
				'aria-describedby': dialog ? `${prefix}-description` : undefined,
				'aria-labelledby': `${prefix}-title`,
				'aria-modal': actions.blocking ? 'true' : undefined,
				class: css(styles.card),
				'data-testid': `${prefix}-card`,
				role: dialog || actions.blocking ? 'dialog' : 'region',
				tabindex: '-1',
			}),
			dialog ? 'iabConsentDialogCard' : 'iabConsentBannerCard'
		);
		const headerCopy = h(
			'div',
			{ class: dialog ? css(classes.dialog.headerContent) : '' },
			h('h2', { class: css(styles.title), id: `${prefix}-title` }, title)
		);
		const header = slot(
			h('div', { class: css(styles.header) }, headerCopy),
			dialog ? 'iabConsentDialogHeader' : 'iabConsentBannerHeader'
		);
		content.append(header);
		if (dialog) {
			header.append(
				h(
					'button',
					{
						'aria-label': all.common.close,
						class: css(classes.dialog.closeButton),
						onclick: () => client.closeDialog(),
						type: 'button',
					},
					all.common.close
				)
			);
			content.addEventListener('keydown', (event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					client.closeDialog();
				}
			});
		}
		const loadFailed = phase() === 'failed';
		if (phase() !== 'ready') {
			headerCopy.append(
				h(
					'p',
					{ role: loadFailed ? 'alert' : 'status' },
					loadFailed ? loadErrorText : t.common.loading
				)
			);
		} else if (dialog) {
			headerCopy.append(
				h(
					'p',
					{ class: css(styles.description), id: `${prefix}-description` },
					t.preferenceCenter.description
				)
			);
			preferences = createIABPreferences(ctx, vendorsFirst, moreVendorsText);
			content.append(
				h('div', { class: css(classes.dialog.body) }, preferences.element)
			);
		} else {
			const summary = resolveIABBannerSummary(readIabState(client, snapshot));
			const bannerCopy = resolveIABBannerCopy(
				t,
				summary,
				bannerOptions.description
			);
			// The link sits inside the sentence, as in the framework banners.
			headerCopy.append(
				h(
					'p',
					{ class: css(styles.description) },
					bannerCopy.descriptionBefore,
					h(
						'button',
						{
							class: css(classes.banner.partnersLink),
							'data-testid': 'iab-consent-banner-partners-link',
							onclick: () => {
								vendorsFirst = true;
								client.openDialog();
							},
							type: 'button',
						},
						bannerCopy.partnersLink
					),
					bannerCopy.descriptionAfter
				)
			);
			headerCopy.append(
				h(
					'ul',
					{ class: css(classes.banner.purposeList) },
					...summary.displayItems.map((name) => h('li', {}, name)),
					bannerCopy.andMore ? h('li', {}, bannerCopy.andMore) : null
				)
			);
			headerCopy.append(
				h(
					'p',
					{ class: css(classes.banner.legitimateInterestNotice) },
					t.banner.legitimateInterestNotice,
					' ',
					t.banner.scopeServiceSpecific
				)
			);
		}
		headerCopy.append(
			...renderLegalLinks({
				keys:
					dialog && surfaceOptions.legalLinks === undefined
						? bannerOptions.legalLinks
						: surfaceOptions.legalLinks,
				labels: all.legalLinks,
				legalLinks: ctx.legalLinks,
				noStyle,
				testIdPrefix: `${prefix}-legal-link`,
			})
		);
		status = h('p', { hidden: true, role: 'alert' });
		content.append(status);
		const labels: Record<PresentationAction, string> = {
			accept: dialog
				? t.common.acceptAll
				: (bannerOptions.acceptButtonText ?? t.common.acceptAll),
			customize: bannerOptions.customizeButtonText ?? t.common.customize,
			dismiss: all.common.dismiss,
			reject: dialog
				? t.common.rejectAll
				: (bannerOptions.rejectButtonText ?? t.common.rejectAll),
			save: t.common.saveSettings,
		};
		content.append(
			renderActionFooter({
				actions,
				buttonTestId: (action) => `${prefix}-${action}-button`,
				footerClassName: styles.footer,
				footerSlot: dialog
					? 'iabConsentDialogFooter'
					: 'iabConsentBannerFooter',
				label: (action) => labels[action],
				noStyle,
				onAction: (action) => {
					void perform(action);
				},
				slot,
				subGroupTestId: `${prefix}-footer-group`,
				testId: `${prefix}-footer`,
				// The banner's buttons take their look the way the standard
				// banner's do: from the theme, with the published policy's
				// button style under the site's own. The dialog keeps its own.
				theme: dialog
					? undefined
					: mergePolicyAppearanceTheme(
							client.theme,
							snapshot.policy?.appearance as PolicyAppearance | undefined
						),
			})
		);
		const branding = slot(
			renderBranding({
				branding: snapshot.branding,
				hide: surfaceOptions.hideBranding ?? false,
				noStyle,
				securedBy: all.common.securedBy,
				surface: dialog ? 'iab-dialog' : 'iab-banner',
			}),
			dialog ? 'iabConsentDialogTag' : 'iabConsentBannerTag'
		);
		if (dialog) {
			if (branding) {
				content.append(branding);
			}
			root = slot(
				h(
					'div',
					{
						[SURFACE_ROOT_ATTRIBUTE]: 'dialog',
						class: css(classes.dialog.root, classes.dialog.dialogVisible),
						'data-testid': `${prefix}-root`,
						dir,
						lang: language,
					},
					content
				),
				'iabConsentDialog'
			);
		} else {
			root = slot(
				h(
					'div',
					{
						[SURFACE_ROOT_ATTRIBUTE]: 'banner',
						class: css(
							classes.banner.root,
							classes.banner.bannerVisible,
							animate ? classes.banner.bannerEntering : ''
						),
						'data-blocking': String(actions.blocking),
						'data-position': 'bottom-left',
						'data-testid': `${prefix}-root`,
						dir,
						lang: language,
					},
					h('div', { class: css(classes.banner.cardShell) }, branding, content)
				),
				'iabConsentBanner'
			);
		}
		if (actions.blocking) {
			overlay = slot(
				h('div', {
					'aria-hidden': 'true',
					class: css(
						styles.overlay,
						styles.overlayVisible,
						!dialog && animate ? classes.banner.overlayEntering : ''
					),
					'data-testid': `${prefix}-overlay`,
					role: 'presentation',
				}),
				dialog ? 'iabConsentDialogOverlay' : 'iabConsentBannerOverlay'
			);
		}
		// A banner that arrives after the page painted fades in. Without
		// `@starting-style` it starts hidden and flips to visible once it
		// is in the document, so the fade still runs.
		const late =
			!dialog && entering && animate && markLateEntry([root, overlay]);
		const flip = late && !noStyle && !supportsStartingStyle();
		if (flip) {
			root.classList.replace(
				classes.banner.bannerVisible,
				classes.banner.bannerHidden
			);
			overlay?.classList.replace(
				classes.banner.overlayVisible,
				classes.banner.overlayHidden
			);
		}
		if (overlay) {
			ctx.root.append(overlay);
		}
		ctx.root.append(root);
		if (flip) {
			void root.offsetHeight;
			root.classList.replace(
				classes.banner.bannerHidden,
				classes.banner.bannerVisible
			);
			overlay?.classList.replace(
				classes.banner.overlayHidden,
				classes.banner.overlayVisible
			);
		}
		if (actions.blocking) {
			// The trap returns focus to what had it when it started. A rebuild
			// removed what had it, so hand the new trap the surface's opener.
			if (replacing && opener?.isConnected && focusLeft()) {
				opener.focus({ preventScroll: true });
			}
			release.push(
				setupScrollLock(),
				setupFocusTrap(content, {
					initialFocus: dialog ? 'first-tabbable' : 'container',
				})
			);
		}
		updateFeedback();
	};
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
			opener = null;
			clear();
			return;
		}
		const iabState = readIabState(client, snapshot);
		if (
			rendered &&
			rendered.ui === ui &&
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
		// A rebuild of the surface already on screen, such as when the
		// vendor list arrives, swaps it in place rather than entering again.
		const entering = rendered?.ui !== ui;
		const replacing = rendered !== null;
		const active = document.activeElement;
		if (active instanceof HTMLElement && !(focusLeft() || holdsFocus())) {
			opener = active;
		}
		clear();
		build(snapshot, ui === 'dialog', entering, replacing);
		rendered = { gvl: iabState?.gvl, phase: phase(), snapshot, ui };
	};
	const hasGvl = (): boolean =>
		Boolean(readIabState(client, client.getSnapshot())?.gvl);
	/** Redraw on each change to the IAB store, and note the vendor list. */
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
			clear();
		},
		sync,
	};
};
