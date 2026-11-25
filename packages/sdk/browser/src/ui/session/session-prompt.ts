/**
 * The contract-2 banner: the Privacy Choices prompt (a Card, Banner or
 * Drawer, the container the session's `state.layout` resolves) with the
 * envelope's copy, footer, links group and, on Customize, its choices in
 * place. The markup and class names are `../prompt/create-prompt-surface.ts`'s;
 * the presentation's class names and stylesheets come from the same
 * container module (`inth.choices.js` on a script tag), so a contract-2
 * page and a contract-1 page show one banner.
 *
 * @packageDocumentation
 * @internal
 */

import type { ResolvedConsentLayout } from '@inth/sdk-core';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import type {
	SurfaceBanner,
	SurfaceHost,
} from '@inth/sdk-ui/utils/envelope-controller';
import type { SurfaceAction } from '@inth/sdk-ui/utils/envelope-surface';

import { dropRejection } from '../../drop-rejection';
import { classes } from '../../generated/styles';
import { classes as expandStyles } from '../../generated/ui/expand';
import { classes as surfaceStyles } from '../../generated/ui/surface';
import { cx, el } from '../parts/el';
import type { PartChild, PartRef } from '../parts/el';
import {
	actionGroups,
	bound,
	carrying,
	categoryRows,
	langOf,
	linkButton,
	linksBox,
	rightEntry,
	switchButton,
} from './session-parts';
import type { ClassMap, SessionEnv } from './session-parts';

/** What one render of the banner takes. */
export interface SessionBannerParams {
	env: SessionEnv;
	shown: SurfaceBanner;
	layout: ResolvedConsentLayout;
	/** The container's class names (`generated/ui/{card,banner,drawer}`). */
	styles: ClassMap;
	/** The options' class names once they loaded, else `null`. */
	options: ClassMap | null;
	/** Customize opened the choices in place. */
	expanded: boolean;
	/** What the banner's status region reads: `announce.expanded` once Customize opened the choices. */
	status: string;
	/** A footer action is about to act: the page region announces its outcome once the banner leaves. */
	onCommit: (action: SurfaceAction) => void;
	host: SurfaceHost;
	ids: { title: string; panel: string };
	refs: { shell: PartRef; card: PartRef; scroll: PartRef };
}

/** The banner's footer button test ids, as #145's prompt names them. */
const BANNER_BUTTON: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};

/** The first-layer rights, objection switches and Close (§4.2). */
const bannerLinks = function bannerLinks(
	params: SessionBannerParams
): HTMLElement | null {
	const { env, host, shown } = params;
	const { noStyle, state } = env;
	const { text } = state;
	return linksBox(env, 'consent-banner-links', [
		...shown.rights.map((right) =>
			rightEntry(env, {
				className: surfaceStyles.rightLink,
				control: right,
				exercised: (right.exercised?.length ?? 0) > 0,
				onClick: () => env.now().banner?.actions.pressRight(right.id, host),
				right: { right: undefined },
				testId: `consent-banner-right-link-${right.id}`,
				text: text.label(right),
			})
		),
		...shown.objections.map((objection) =>
			carrying(
				`objection:${objection.id}`,
				switchButton(env, {
					children: [
						el(
							'span',
							{ class: cx(noStyle, classes.switch.track) },
							el('span', { class: cx(noStyle, classes.switch.thumb) })
						),
					],
					className: classes.switch.root,
					onToggle: () => {
						const live = env.now().banner;
						const current = live?.objections.find((c) => c.id === objection.id);
						dropRejection(
							live?.actions.press(objection.id, {
								value: current?.value !== true,
							}) ?? Promise.resolve()
						);
					},
					row: {
						checked: objection.value === true,
						disabled: objection.disabled === true,
						id: objection.id,
						title: text.label(objection),
					},
					size: 'small',
					testId: `consent-banner-objection-${objection.id}`,
				})
			)
		),
		shown.close
			? linkButton(env, {
					className: surfaceStyles.rightLink,
					control: shown.close,
					onClick: () => env.now().banner?.actions.close(),
					testId: 'consent-banner-right-link-close',
					text: text.label(shown.close),
				})
			: null,
	]);
};

/**
 * The choices in place: the session's settings rows, as React's prompt
 * shows them (`SessionCategoryRows`), staged until Save.
 */
const choices = function choices(
	params: SessionBannerParams,
	options: ClassMap
): PartChild[] {
	const { env } = params;
	return [
		categoryRows(env, {
			actions: () => env.now().actions.as('banner'),
			dialog: options,
			expand: expandStyles,
			idPrefix: 'inth-sess-b',
			stale: true,
			surface: 'consent-banner',
		}),
	];
};

/** The footer: the first layer's actions, or settings' once the choices show. */
const footer = function footer(
	params: SessionBannerParams,
	open: boolean
): PartChild[] {
	const { env, host, shown, styles } = params;
	const { settings } = env.state;
	const actions = open && settings ? settings : shown.footer;
	const allInOne = params.layout.flow === 'all-in-one';
	const group = actionGroups(env, {
		actions,
		groupClass: cx(env.noStyle, surfaceStyles.actionGroup, styles.actionGroup),
		groupTestId: 'consent-banner-footer-sub-group',
		onAction: (action) => {
			params.onCommit(action);
			const live = env.now();
			if (open && settings) {
				live.actions.as('banner').act(action, host);
			} else {
				live.banner?.actions.act(action, host);
			}
		},
		// Customize opens the choices in place, so their footer and an
		// all-in-one prompt have none; the first layer has no Save.
		shows: (action) =>
			action === 'customize'
				? !(open && settings) && !allInOne
				: !(action === 'save' && !(open && settings)),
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
		if (params.layout.type !== 'banner' || params.expanded) {
			customize.setAttribute('aria-controls', params.ids.panel);
		}
	}
	return group;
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
	const { text } = state;
	const allInOne = layout.flow === 'all-in-one';
	const open = allInOne || params.expanded;
	const bar = layout.type === 'banner' && !open;
	const blocking = state.blocking && layout.blocking;
	const panelContent =
		open && params.options ? choices(params, params.options) : [];
	const scroll = el(
		'div',
		{
			class: cx(noStyle, expandStyles.scroll),
			'data-testid': 'consent-banner-body',
			ref: refs.scroll,
		},
		...panelContent
	);
	const title = el(
		'h2',
		{
			class: cx(
				noStyle,
				bar ? surfaceStyles.visuallyHidden : surfaceStyles.title
			),
			'data-testid': 'consent-banner-title',
			id: ids.title,
			...langOf(shown.title, text.language),
		},
		shown.title?.text ?? ''
	);
	const description = shown.body
		? carrying(
				'firstLayer',
				el(
					'p',
					{
						class: cx(noStyle, bar ? styles.text : surfaceStyles.description),
						'data-testid': 'consent-banner-description',
						...langOf(shown.body, text.language),
					},
					shown.body.text
				)
			)
		: null;
	const footerContent = footer(params, open);
	const links = bannerLinks(params);

	let body: PartChild[];
	if (bar) {
		body = [
			title,
			el(
				'div',
				{ class: cx(noStyle, styles.row) },
				description,
				el(
					'div',
					{
						class: cx(noStyle, styles.actions),
						'data-testid': 'consent-banner-footer',
					},
					...footerContent
				)
			),
			links,
		];
	} else {
		body = [
			el(
				'div',
				{
					class: cx(noStyle, surfaceStyles.head, styles.head),
					'data-testid': 'consent-banner-header',
				},
				title,
				description
			),
			allInOne
				? el(
						'div',
						{
							class: cx(noStyle, styles.body),
							'data-testid': 'consent-banner-expand-panel',
						},
						scroll
					)
				: el(
						'div',
						{
							class: cx(noStyle, expandStyles.panel),
							'data-open': params.expanded ? 'true' : 'false',
							'data-testid': 'consent-banner-expand-panel',
							id: ids.panel,
							inert: !params.expanded,
						},
						el('div', { class: cx(noStyle, expandStyles.inner) }, scroll)
					),
			el(
				'div',
				{
					class: cx(noStyle, surfaceStyles.footer, styles.footer),
					'data-testid': 'consent-banner-footer',
				},
				...footerContent
			),
			links,
		];
	}

	return bound(
		'surface',
		el(
			'div',
			{
				[SURFACE_ROOT_ATTRIBUTE]: 'banner',
				class: cx(noStyle, surfaceStyles.root, styles.root),
				'data-blocking': blocking ? 'true' : undefined,
				// The site's container from the envelope, as placed on desktop.
				'data-container': state.layout?.desktop.placement,
				'data-edge-style': layout.edgeStyle,
				'data-expanded': params.expanded ? 'true' : undefined,
				'data-flow': layout.flow,
				'data-placement': layout.placement,
				// The envelope the banner shows, as React's contract-2 root names it.
				'data-prompt': shown.view.envelope.hash,
				'data-state': 'open',
				'data-testid': 'consent-banner-root',
				dir: text.dir,
				lang: text.language,
			},
			blocking
				? el('div', {
						'aria-hidden': 'true',
						class: cx(noStyle, surfaceStyles.scrim),
						'data-testid': 'consent-banner-overlay',
					})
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
					...body,
					el(
						'output',
						{
							'aria-atomic': 'true',
							'aria-live': 'polite',
							class: cx(noStyle, surfaceStyles.visuallyHidden),
							'data-testid': 'consent-banner-status',
						},
						params.status
					)
				)
			)
		)
	);
};
