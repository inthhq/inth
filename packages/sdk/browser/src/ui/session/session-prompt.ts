/**
 * The contract-2 banner: the Privacy Choices prompt (a Card, Banner or
 * Drawer, the container the session's `state.layout` resolves) drawn with
 * contract 1's parts, from the envelope (`envelopePanel`). The markup and
 * class names are `../prompt/create-prompt-surface.ts`'s; the choices
 * Customize opens are contract 1's rights rows and category group, which
 * this file takes from the options module (`inth.choices.js` on a script
 * tag) with their stylesheets. So a contract-2 page and a contract-1 page
 * show one banner; only the words differ, and they are the pack's.
 *
 * @packageDocumentation
 * @internal
 */

import type { LegalLinks, ResolvedConsentLayout } from '@inth/sdk-core';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import { EARLY_TAP_OPT_OUT } from '@inth/sdk-core/surface-actions';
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
import { cx, el, icon } from '../parts/el';
import type { PartChild, PartRef } from '../parts/el';
import { renderLegalLinks } from '../render-legal-links';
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
	shown: SurfaceBanner;
	layout: ResolvedConsentLayout;
	/** The container's class names (`generated/ui/{card,banner,drawer}`). */
	styles: ClassMap;
	/** The options module once it loaded and its rules are in, else `null`. */
	options: SessionPanelModule | null;
	/** The stateful parts the choices render with. */
	views: SessionViews;
	/** Customize opened the choices in place. */
	expanded: boolean;
	/** The choices are mounted (folded until `expanded`). */
	panelWanted: boolean;
	/** The prompt leaves: it plays its exit and takes no input. */
	leaving: boolean;
	/** A choice is in flight: the prompt takes no input until core answers. */
	frozen: boolean;
	/** What the banner's status region reads. */
	status: string;
	/** A footer action or the Close was pressed. */
	onAct: (action: SurfaceAction | 'close', open: boolean) => void;
	/** The notice's action: opens the rights in place. */
	onNotice: (kind: 'right' | 'settings') => void;
	/** A rights row recorded a choice: announce it. */
	announce: (text: string) => void;
	host: SurfaceHost;
	/** The host's legal links, and which the banner shows. */
	legalLinks: LegalLinks | undefined;
	legalKeys: readonly (keyof LegalLinks)[] | null;
	ids: { title: string; panel: string; prefix: string };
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

/** The dialog's ×, as the prompt's Close draws it. */
const closeIcon = () => icon(16, ['M18 6 6 18M6 6l12 12']);

/** `lang` and `dir` of panel text in another language than the surface's. */
const textAttrs = (text: PanelText | null | undefined) => ({
	dir: text?.dir,
	lang: text?.lang,
});

/**
 * The footer: the first layer's actions, or settings' once a choice's
 * options show. A notice keeps its first layer's footer (OK) with its
 * options open, as contract 1 does.
 */
const footer = function footer(
	params: SessionBannerParams,
	panel: EnvelopePanel,
	open: boolean,
	inBar: boolean
): PartChild[] {
	const { env, shown, styles } = params;
	const { settings } = env.state;
	const notice = panel.variant === 'notice';
	const useSettings = open && !notice && settings !== null;
	const actions = useSettings ? settings : shown.footer;
	const allInOne = params.layout.flow === 'all-in-one';
	const group = actionGroups(env, {
		actions,
		groupClass: cx(env.noStyle, surfaceStyles.actionGroup, styles.actionGroup),
		groupTestId: 'consent-banner-footer-sub-group',
		onAction: (action) => params.onAct(action, useSettings),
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
	return [
		...sessionRightsRows(env, {
			announce: params.announce,
			idPrefix,
			module: options,
			slotKey: 'consentBannerRightsRow',
			source: 'banner',
			surface: 'consent-banner',
			views: params.views,
		}),
		...sessionCategoryGroup(env, {
			idPrefix,
			module: options,
			rerender: params.rerender,
			source: 'banner',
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
// oxlint-disable-next-line max-lines-per-function, complexity -- The tree mirrors `createPromptSurface`'s.
export const buildSessionBanner = function buildSessionBanner(
	params: SessionBannerParams
): HTMLElement {
	const { env, layout, shown, styles, ids, refs } = params;
	const { noStyle, state } = env;
	const { slot } = env.view.ctx;
	const { text } = state;
	const panel = envelopePanel(state, 'banner');
	const allInOne = layout.flow === 'all-in-one';
	const open = allInOne || params.expanded;
	const barCollapsed = layout.type === 'banner' && !params.expanded;
	const { blocking } = layout;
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
		},
		...panelContent
	);
	const legal = (keys: readonly (keyof LegalLinks)[] | null) =>
		renderLegalLinks({
			...sessionLegalLinks(state, env.session, params.legalLinks, keys),
			noStyle,
			testIdPrefix: 'consent-banner-legal-link',
		});
	const barKeys =
		params.legalKeys?.filter((key) => key === 'privacyPolicy') ?? null;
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
				...langOf(shown.title, text.language),
			},
			shown.title?.text ?? ''
		),
		'consentBannerTitle'
	);
	const description = slot(
		carrying(
			'firstLayer',
			el(
				'p',
				{
					class: cx(
						noStyle,
						barCollapsed ? styles.text : surfaceStyles.description
					),
					'data-testid': 'consent-banner-description',
					...langOf(shown.body, text.language),
				},
				shown.body?.text ?? '',
				...legal(barCollapsed ? barKeys : params.legalKeys)
			)
		),
		'consentBannerDescription'
	);
	// The × in the container's top corner: after the text in the head, and
	// at the end of a collapsed Banner's row. Its name is the pack's.
	const close = panel.close
		? bound(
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
			)
		: null;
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
				// The envelope offers Close: the text leaves room for its ×.
				'data-close': panel.close ? 'true' : undefined,
				// The site's container from the envelope, as placed on desktop.
				'data-container': state.layout?.desktop.placement,
				'data-edge-style': layout.edgeStyle,
				'data-expanded': params.expanded ? 'true' : undefined,
				'data-flow': layout.flow,
				'data-placement': layout.placement,
				// The envelope the banner shows, as React's contract-2 root names it.
				'data-prompt': shown.view.envelope.hash,
				'data-state': params.leaving ? 'closed' : 'open',
				'data-testid': 'consent-banner-root',
				'data-variant': panel.variant,
				dir: text.dir,
				// A prompt on its way out, or holding a choice core has not
				// answered yet, takes no input (PERM-05).
				inert: params.leaving || params.frozen,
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
					'aria-labelledby': blocking ? ids.title : undefined,
					'aria-modal': blocking ? 'true' : undefined,
					class: cx(noStyle, surfaceStyles.shell, styles.shell),
					'data-testid': 'consent-banner-shell',
					ref: refs.shell,
					role: blocking ? 'dialog' : undefined,
				},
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
