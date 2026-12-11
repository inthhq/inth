/**
 * The contract-2 banner: the Privacy Choices prompt (a Card, Banner, Pill or
 * Drawer, the container the session's `state.layout` resolves) drawn with
 * contract 1's parts, from the envelope (`envelopePanel`). Handles both the
 * first-layer prompt (with choices expanded in place on Customize) and
 * reopened settings (`reopened: true`, `data-reopened="true"`).
 *
 * @packageDocumentation
 * @internal
 */

import type { LegalLinks, ResolvedConsentLayout } from '@inth/sdk-core';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import { EARLY_TAP_OPT_OUT } from '@inth/sdk-core/surface-actions';
import {
	BRAND_MARKS,
	brandingTagHiddenText,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from '@inth/sdk-ui/utils/branding';
import type { BrandMark } from '@inth/sdk-ui/utils/branding';
import type {
	SurfaceBanner,
	SurfaceHost,
} from '@inth/sdk-ui/utils/envelope-controller';
import { envelopePanel } from '@inth/sdk-ui/utils/envelope-primitives';
import type {
	EnvelopePanel,
	PanelText,
} from '@inth/sdk-ui/utils/envelope-primitives';
import type { SurfaceAction } from '@inth/sdk-ui/utils/envelope-surface';

import { classes as expandStyles } from '../../generated/ui/expand';
import { classes as surfaceStyles } from '../../generated/ui/surface';
import { consentButton } from '../parts/consent-button';
import { cx, el, icon } from '../parts/el';
import type { PartChild, PartRef } from '../parts/el';
import { renderLegalLinks } from '../render-legal-links';
import { securedByFor } from '../secured-by';
import {
	actionGroups,
	bound,
	carrying,
	langOf,
	sessionCategoryGroup,
	sessionLegalLinks,
	sessionRightsRows,
} from './session-parts';
import type {
	ClassMap,
	SessionEnv,
	SessionPanelModule,
	SessionViews,
} from './session-parts';

/** What one render of the banner takes. */
export interface SessionBannerParams {
	env: SessionEnv;
	shown: SurfaceBanner | null;
	layout: ResolvedConsentLayout;
	/** The container's class names (`generated/ui/{card,banner,pill,drawer}`). */
	styles: ClassMap;
	/** The options module once it loaded and its rules are in, else `null`. */
	options: SessionPanelModule | null;
	/** The stateful parts the choices render with. */
	views: SessionViews;
	/** Customize or reopened settings have the choices open in place. */
	expanded: boolean;
	/** Reopened in settings mode (`openDialog()` / `openSettings()`). */
	reopened: boolean;
	/**
	 * Shown after the page painted, as React's `useLateEntry` decides: it
	 * fades in. Without it, a banner that shows with the first paint skips
	 * its entrance animation.
	 */
	lateEntry?: boolean;
	/** The choices are mounted (folded until `expanded`). */
	panelWanted: boolean;
	/** A choice is in flight: the prompt takes no input until core answers. */
	frozen: boolean;
	/** What the banner's status region reads. */
	status: string;
	/** A footer action or the first-layer Close was pressed. */
	onAct: (action: SurfaceAction | 'close', open: boolean) => void;
	/** Reopened settings' Close × or US Done was pressed. */
	onCloseSettings: () => void;
	/** The notice's action: opens the rights in place. */
	onNotice: (kind: 'right' | 'settings') => void;
	/** A rights row recorded a choice: announce it. */
	announce: (text: string) => void;
	host: SurfaceHost;
	/** The host's legal links, and which the banner shows. */
	legalLinks: LegalLinks | undefined;
	legalKeys: readonly (keyof LegalLinks)[] | null;
	ids: { description: string; title: string; panel: string; prefix: string };
	refs: {
		shell: PartRef;
		card: PartRef;
		scroll: PartRef;
		panel: PartRef;
		expand: PartRef;
	};
	/** Render again, after a part's own state changed. */
	rerender: () => void;
}

/** The banner's footer button test ids, as #145's prompt names them. */
const BANNER_BUTTON: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};

/** The × glyph, as the prompt's Close draws it. */
const closeIcon = () => icon(16, ['M18 6 6 18M6 6l12 12']);

const drawBrandMark = function drawBrandMark(mark: BrandMark): SVGSVGElement {
	const glyph = BRAND_MARKS[mark];
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('aria-hidden', 'true');
	if (surfaceStyles.tagMark) {
		svg.setAttribute('class', surfaceStyles.tagMark);
	}
	svg.setAttribute('fill', 'none');
	svg.setAttribute('viewBox', glyph.viewBox);
	for (const path of glyph.paths) {
		const node = document.createElementNS(svg.namespaceURI, 'path');
		node.setAttribute('fill', 'currentColor');
		node.setAttribute('d', path.d);
		if (path.evenOdd) {
			node.setAttribute('fill-rule', 'evenodd');
			node.setAttribute('clip-rule', 'evenodd');
		}
		svg.append(node);
	}
	return svg;
};

/** The "Consent by [INTH]" tag (BNR-11, §5). Only the Inth backend hides it. */
const buildBrandingTag = function buildBrandingTag(
	env: SessionEnv,
	styles: ClassMap
): HTMLElement | null {
	const tag = resolveBrandingTag({
		branding: env.session.view?.branding,
		hostname:
			typeof window === 'undefined' ? undefined : window.location.hostname,
	});
	if (!tag) {
		return null;
	}
	// As on the live tag: translated words take their language's direction.
	const securedBy = securedByFor(env.state.text.language);
	return el(
		'a',
		{
			class: [surfaceStyles.tag, styles.tag].filter(Boolean).join(' '),
			dir: securedBy ? env.state.text.dir : 'ltr',
			href: tag.href,
			rel: 'noreferrer',
			target: '_blank',
		},
		el('span', {}, securedBy ?? 'Consent by'),
		drawBrandMark(tag.brand),
		el(
			'span',
			{ class: surfaceStyles.visuallyHidden },
			brandingTagHiddenText(tag.brand, OPENS_IN_NEW_TAB)
		)
	);
};

/** `lang` and `dir` of panel text in another language than the surface's. */
const textAttrs = (text: PanelText | null | undefined) => ({
	dir: text?.dir,
	lang: text?.lang,
});

/**
 * The footer: Done for reopened US settings (rights apply immediately),
 * settings' actions for reopened EU settings or expanded choices, or the
 * first layer's actions (a notice keeps OK with its options open).
 */
const footer = function footer(
	params: SessionBannerParams,
	panel: EnvelopePanel,
	open: boolean,
	inBar: boolean
): PartChild[] {
	const { env, shown, styles } = params;
	const { settings, slots } = env.state;
	const notice = panel.variant === 'notice';
	const settingsEU = settings?.orderedActions.includes('save') === true;
	if (params.reopened && !settingsEU) {
		return [
			consentButton({
				attrs: {
					'data-testid': 'consent-banner-done-button',
					on: { click: params.onCloseSettings },
				},
				children: [slots['dialog.done']],
				env: env.view,
				isPrimary: true,
			}),
		];
	}
	const useSettings =
		(params.reopened || (open && !notice)) && settings !== null;
	const actions = useSettings ? settings : (shown?.footer ?? null);
	if (!actions) {
		return [];
	}
	const allInOne = params.layout.flow === 'all-in-one';
	const group = actionGroups(env, {
		actions,
		groupClass: cx(env.noStyle, surfaceStyles.actionGroup, styles.actionGroup),
		groupTestId: 'consent-banner-footer-sub-group',
		onAction: (action) => params.onAct(action, useSettings),
		saveDisabled: params.reopened ? !env.state.canSave : false,
		saveSlot: 'consentBannerSaveButton',
		// Customize opens the choices in place: all-in-one shows them
		// already, and a notice's is its own action. The first layer has
		// no Save.
		shows: (action) => {
			if (action === 'customize') {
				return !(useSettings || allInOne || notice);
			}
			return !(action === 'save' && !useSettings);
		},
		slotGroup: 'consentBannerFooterSubGroup',
		testId: (action) => BANNER_BUTTON[action],
	});
	// Customize names the panel it opens (PERM-09), as #145's does.
	const customize = group
		.flatMap((node) =>
			node instanceof HTMLElement
				? [node, ...node.querySelectorAll<HTMLElement>('[data-action]')]
				: []
		)
		.find((node) => node.dataset.action === 'customize');
	if (customize) {
		customize.setAttribute('aria-expanded', params.expanded ? 'true' : 'false');
		if (!inBar) {
			customize.setAttribute('aria-controls', params.ids.panel);
		}
	}
	const { noticeAction } = panel;
	if (!(noticeAction && !open)) {
		return group;
	}
	// The notice's action reads as a link, in the text-on-surface blue in
	// both palettes (VIS-02), and opens the rights in place.
	const action = env.view.ctx.slot(
		bound(
			noticeAction.control.id,
			el(
				'button',
				{
					// The script tag replays no early tap.
					[EARLY_TAP_OPT_OUT]: 'off',
					'aria-controls': inBar ? undefined : params.ids.panel,
					'aria-expanded': params.expanded ? 'true' : 'false',
					class: cx(env.noStyle, surfaceStyles.rightLink),
					'data-action': 'customize',
					'data-testid': 'consent-banner-right-link-opt-out',
					on: { click: () => params.onNotice(noticeAction.kind) },
					ref: params.refs.expand,
					type: 'button',
				},
				noticeAction.label.lang
					? el('span', textAttrs(noticeAction.label), noticeAction.label.text)
					: noticeAction.label.text
			)
		),
		'consentBannerRightLink'
	);
	return [action, ...group];
};

/**
 * The choices in place: contract 1's rights rows, then its category group
 * with the vendor tables, from the envelope, staged until Save.
 */
const choices = function choices(
	params: SessionBannerParams,
	options: SessionPanelModule
): PartChild[] {
	const { env, ids } = params;
	const idPrefix = ids.prefix;
	const source = params.reopened ? 'dialog' : 'banner';
	return [
		...sessionRightsRows(env, {
			announce: params.announce,
			idPrefix,
			module: options,
			slotKey: 'consentBannerRightsRow',
			source,
			surface: 'consent-banner',
			views: params.views,
		}),
		...sessionCategoryGroup(env, {
			idPrefix,
			module: options,
			rerender: params.rerender,
			source,
			stale: true,
			surface: 'consent-banner',
			view: params.views.categories('banner'),
		}),
	];
};

/**
 * The banner for one render. Builds the tree only; `mountSessionUI`
 * morphs it onto the mounted one and runs its effects.
 */
// oxlint-disable-next-line max-lines-per-function, complexity -- The tree mirrors `PromptSurface`'s.
export const buildSessionBanner = function buildSessionBanner(
	params: SessionBannerParams
): HTMLElement {
	const { env, layout, reopened, shown, styles, ids, refs } = params;
	const { noStyle, state } = env;
	const { slot } = env.view.ctx;
	const { slots, text } = state;
	const panel = envelopePanel(state, reopened ? 'dialog' : 'banner');
	const allInOne = layout.flow === 'all-in-one';
	const open = allInOne || params.expanded;
	const barCollapsed =
		(layout.type === 'banner' || layout.type === 'pill') && !params.expanded;
	const { blocking } = layout;
	const settingsEU = state.settings?.orderedActions.includes('save') === true;
	const rightLocked = state.rightEntries.some(
		({ control }) =>
			control.disabled === true && state.text.noteOf(control) !== null
	);
	const panelContent =
		(params.panelWanted || open) && params.options
			? choices(params, params.options)
			: [];
	const scroll = el(
		'div',
		{
			class: cx(noStyle, expandStyles.scroll),
			'data-testid': 'consent-banner-body',
			ref: refs.scroll,
			tabindex: '-1',
		},
		...panelContent
	);
	const legal = (keys: readonly (keyof LegalLinks)[] | null) =>
		renderLegalLinks({
			...sessionLegalLinks(state, env.session, params.legalLinks, keys),
			noStyle,
			opensInNewTab: OPENS_IN_NEW_TAB,
			testIdPrefix: 'consent-banner-legal-link',
		});
	const barKeys =
		params.legalKeys?.filter((key) => key === 'privacyPolicy') ?? null;
	const titleText = reopened
		? slots['dialog.title']
		: (shown?.title?.text ?? '');
	const title = slot(
		el(
			'h2',
			{
				class: cx(
					noStyle,
					barCollapsed ? surfaceStyles.visuallyHidden : surfaceStyles.title
				),
				'data-testid': 'consent-banner-title',
				id: ids.title,
				...langOf(reopened ? null : (shown?.title ?? null), text.language),
			},
			titleText
		),
		'consentBannerTitle'
	);
	let descText = shown?.body?.text ?? '';
	if (reopened) {
		descText = !settingsEU && rightLocked ? '' : slots['dialog.intro'];
	}
	const descElement = el(
		'p',
		{
			class: cx(
				noStyle,
				barCollapsed ? styles.text : surfaceStyles.description
			),
			'data-testid': 'consent-banner-description',
			id: ids.description,
			...langOf(reopened ? null : (shown?.body ?? null), text.language),
		},
		descText,
		...legal(barCollapsed ? barKeys : params.legalKeys)
	);
	const description = slot(
		!reopened && shown?.body
			? carrying('firstLayer', descElement)
			: descElement,
		'consentBannerDescription'
	);
	// The × in the container's top corner: reopened settings can always close
	// without a choice; on the first layer, Close appears only when the
	// presentation asks for it.
	let close: HTMLElement | null = null;
	if (reopened) {
		close = el(
			'button',
			{
				'aria-label': slots['dialog.close'],
				class: cx(noStyle, surfaceStyles.close),
				'data-testid': 'consent-banner-settings-close',
				on: { click: params.onCloseSettings },
				type: 'button',
			},
			closeIcon()
		);
	} else if (panel.close) {
		close = bound(
			panel.close.control.id,
			el(
				'button',
				{
					'aria-label': panel.close.label.text,
					class: cx(noStyle, surfaceStyles.close),
					'data-testid': 'consent-banner-close',
					on: { click: () => params.onAct('close', false) },
					type: 'button',
					...textAttrs(panel.close.label),
				},
				closeIcon()
			)
		);
	}
	const status = el(
		'output',
		{
			'aria-atomic': 'true',
			'aria-live': 'polite',
			class: cx(noStyle, surfaceStyles.visuallyHidden),
			'data-testid': 'consent-banner-status',
		},
		params.status
	);

	const tag = buildBrandingTag(env, styles);
	let body: PartChild[];
	if (barCollapsed) {
		body = [
			title,
			el(
				'div',
				{ class: cx(noStyle, styles.row) },
				description,
				slot(
					el(
						'div',
						{
							class: cx(noStyle, styles.actions),
							'data-testid': 'consent-banner-footer',
						},
						...footer(params, panel, false, true)
					),
					'consentBannerFooter'
				),
				close
			),
			status,
		];
	} else {
		body = [
			slot(
				el(
					'div',
					{
						class: cx(noStyle, surfaceStyles.head, styles.head),
						'data-testid': 'consent-banner-header',
					},
					title,
					description,
					close
				),
				'consentBannerHeader'
			),
			allInOne
				? slot(
						el(
							'div',
							{
								class: cx(noStyle, styles.body),
								'data-testid': 'consent-banner-expand-panel',
							},
							scroll
						),
						'consentBannerExpand'
					)
				: slot(
						el(
							'div',
							{
								class: cx(noStyle, expandStyles.panel),
								'data-open': params.expanded ? 'true' : 'false',
								'data-testid': 'consent-banner-expand-panel',
								id: ids.panel,
								inert: !params.expanded,
								ref: refs.panel,
							},
							el('div', { class: cx(noStyle, expandStyles.inner) }, scroll)
						),
						'consentBannerExpand'
					),
			status,
			slot(
				el(
					'div',
					{
						class: cx(noStyle, surfaceStyles.footer, styles.footer),
						'data-testid': 'consent-banner-footer',
					},
					...footer(params, panel, open, false)
				),
				'consentBannerFooter'
			),
		];
	}

	// The root's `data-inth-surface` marks the surface for the render
	// check too (`mountSessionUI` binds it as `surface`).
	return slot(
		el(
			'div',
			{
				[SURFACE_ROOT_ATTRIBUTE]: 'banner',
				class: cx(noStyle, surfaceStyles.root, styles.root),
				'data-blocking': blocking ? 'true' : undefined,
				// The envelope offers Close or reopened settings show their ×.
				'data-close': reopened || panel.close ? 'true' : undefined,
				// The site's container from the envelope, as placed on desktop.
				'data-container': state.layout?.desktop.placement,
				'data-edge-style': layout.edgeStyle,
				'data-entry': params.lateEntry === true ? 'late' : 'immediate',
				'data-expanded': params.expanded ? 'true' : undefined,
				'data-flow': layout.flow,
				'data-placement': layout.placement,
				// The envelope the banner shows, as React's contract-2 root names it.
				'data-prompt': shown?.view.envelope.hash,
				'data-reopened': reopened ? 'true' : undefined,
				// The prompt has no exit animation, so it is always open.
				'data-state': 'open',
				'data-testid': 'consent-banner-root',
				'data-variant': panel.variant,
				dir: text.dir,
				// A prompt holding a choice core has not answered yet takes no
				// input (PERM-05).
				inert: params.frozen,
				lang: text.language,
			},
			blocking
				? slot(
						el('div', {
							'aria-hidden': 'true',
							class: cx(noStyle, surfaceStyles.scrim),
							'data-testid': 'consent-banner-overlay',
						}),
						'consentBannerOverlay'
					)
				: null,
			el(
				'div',
				{
					// A blocking dialog reads its body as its description when it opens.
					'aria-describedby':
						blocking && descText.trim() !== '' ? ids.description : undefined,
					'aria-labelledby': blocking ? ids.title : undefined,
					'aria-modal': blocking ? 'true' : undefined,
					class: cx(noStyle, surfaceStyles.shell, styles.shell),
					'data-testid': 'consent-banner-shell',
					ref: refs.shell,
					role: blocking ? 'dialog' : undefined,
				},
				tag,
				slot(
					el(
						'section',
						{
							'aria-labelledby': blocking ? undefined : ids.title,
							class: cx(noStyle, surfaceStyles.card, styles.card),
							'data-testid': 'consent-banner-card',
							ref: refs.card,
							role: blocking ? undefined : 'region',
							tabindex: '-1',
						},
						...body
					),
					'consentBannerCard'
				)
			)
		),
		'consentBanner'
	);
};
