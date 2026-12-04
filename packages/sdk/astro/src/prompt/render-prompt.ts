/**
 * The consent prompt's markup: a Card, Banner or Drawer, the same
 * elements, attributes, test ids and ARIA as React's prompt surface.
 * The server renders it collapsed, on the desktop layout; the browser
 * renders every later state from the same function.
 *
 * @internal
 */

import type { ResolvedConsentLayout } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { BRAND_MARKS, getTextDirection } from '@inth/sdk/ui/utils';
import type { LegalLinkEntry } from '@inth/sdk/ui/utils';
import { BANNER_OPEN_ATTRIBUTE } from '@inth/sdk/ui/utils/envelope-styles';
import { OPT_OUT_ICON } from '@inth/sdk/ui/utils/opt-out-icon';

import { SESSION_BANNER_ATTRIBUTE } from '../banner/prompt-slot.model';
import { h, raw } from '../parts/vnode.model';
import type { VAttributes, VChild, VElement } from '../parts/vnode.model';
import type { PromptButton, PromptView } from './prompt.model';
import type {
	PromptSession,
	PromptSessionLink,
	SessionPromptModel,
} from './session-prompt.model';

/** The prompt's live state. */
export interface PromptViewState {
	/** The layout that applies: desktop, or phone under `PHONE_LAYOUT_QUERY`. */
	layout: ResolvedConsentLayout;
	/** A choice is in flight: the prompt takes no input until core answers. */
	frozen?: boolean;
	/** The session's expanded flag, ignored all-in-one. */
	expanded: boolean;
	/** Reopened as settings (Privacy Choices / Preferences). */
	reopened?: boolean;
	/**
	 * Shown after the page painted, as React's `useLateEntry` decides: it
	 * fades in. Without it, a banner that shows with the first paint skips
	 * its entrance animation.
	 */
	lateEntry?: boolean;
	/** The card's status text. */
	status: string;
	/** The options, once loaded; rendered inside the scroll area. */
	panel: VChild;
	/** Element ids, unique per prompt (SR-05). */
	ids: PromptIds;
}

/** The prompt's element ids. */
export interface PromptIds {
	prefix: string;
	panel: string;
	title: string;
}

/** The prompt's id prefix, the same on the server and in the browser. */
export const PROMPT_ID_PREFIX = 'inth-pc-banner';

/** Ids for a prefix, as React builds them from `useId`. */
export const promptIds = function promptIds(prefix: string): PromptIds {
	return {
		panel: `${prefix}-panel`,
		prefix,
		title: `${prefix}-title`,
	};
};

const bool = (value: boolean): string => (value ? 'true' : 'false');
const flag = (value: boolean): string | undefined => (value ? '' : undefined);

/** `class` and `style` from a binding, merged with other attributes. */
const bound = function bound(
	binding: { class: string | undefined; style: string | undefined },
	attrs: VAttributes
): VAttributes {
	return { class: binding.class, style: binding.style, ...attrs };
};

/** A class list, or none under `noStyle`. */
const cx = function cx(
	model: PromptView,
	...names: (string | undefined)[]
): string | undefined {
	if (model.noStyle) {
		return undefined;
	}
	return names.filter(Boolean).join(' ') || undefined;
};

/** The brand mark, as React's `BrandMarkIcon` renders it. */
const brandMark = function brandMark(
	mark: 'inth' | 'c15t',
	className: string | undefined
): VElement {
	const glyph = BRAND_MARKS[mark];
	const paths = glyph.paths
		.map((path) =>
			path.evenOdd
				? `<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="${path.d}"></path>`
				: `<path fill="currentColor" d="${path.d}"></path>`
		)
		.join('');
	return raw(
		'svg',
		{
			'aria-hidden': 'true',
			class: className,
			fill: 'none',
			viewBox: glyph.viewBox,
			xmlns: 'http://www.w3.org/2000/svg',
		},
		paths
	);
};

/** The "Consent by [INTH]" tag (BNR-11). Only the Inth backend hides it. */
const consentTag = function consentTag(model: PromptView): VElement | null {
	const { tag } = model;
	if (!tag) {
		return null;
	}
	const { surface } = model.classNames;
	return h(
		'a',
		{
			class: tag.className || undefined,
			dir: 'ltr',
			href: tag.href,
			rel: 'noreferrer',
			target: '_blank',
		},
		h('span', {}, tag.securedBy),
		brandMark(tag.brand, surface.tagMark),
		h(
			'span',
			{ class: surface.visuallyHidden },
			tag.brand === 'inth' ? 'Inth' : 'c15t'
		)
	);
};

/** The inline legal links after a description, as React's `InlineLegalLinks`. */
const legalLinks = function legalLinks(
	model: PromptView,
	entries: readonly LegalLinkEntry[]
): VElement | null {
	if (entries.length === 0) {
		return null;
	}
	return h(
		'span',
		{},
		' ',
		entries.map((link) =>
			h(
				'span',
				{},
				h(
					'a',
					{
						class: cx(model, model.classNames.legalLinks.legalLink),
						'data-testid': `consent-banner-legal-link-${link.key}`,
						href: link.href,
						rel: link.rel,
						target: link.target,
					},
					link.separated ? `${link.label},` : link.label
				),
				link.separated ? ' ' : null
			)
		)
	);
};

/** Which React `ConsentButton` a prompt button is. */
type ButtonAction = 'reject' | 'accept' | 'customize' | 'dismiss' | 'save';

/** A stock consent button, as `ConsentButton` renders it. */
const consentButton = function consentButton(
	model: PromptView,
	action: ButtonAction,
	label: string,
	attrs: VAttributes = {},
	look: PromptButton = model.buttons[action]
): VElement {
	const style: PromptButton = look;
	return h(
		'button',
		{
			class: style.class,
			// The early-tap script holds a tap on Reject, Allow, Customize or
			// OK until the prompt's chunk replays it through its handlers.
			'data-action': action,
			'data-mode': style.mode,
			'data-size': model.noStyle ? undefined : 'small',
			'data-testid': `consent-banner-${action}-button`,
			'data-variant': style.variant,
			style: style.style,
			type: 'button',
			...attrs,
		},
		label
	);
};

/** `lang` and `dir` for text kept in another language than the banner's (§5.4). */
const langAttributes = (lang: string | undefined): VAttributes =>
	lang ? { dir: getTextDirection(lang), lang } : {};

/** The dialog's ×, which the banner's Close shows (§11). */
const CLOSE_ICON = '<path d="M18 6 6 18M6 6l12 12"></path>';

/** The CPPA opt-out icon in its official colours, on a right link that asks for it (§4.6). */
const optOutIcon = function optOutIcon(session: PromptSession): VElement {
	return h(
		'svg',
		{
			'aria-hidden': 'true',
			class: session.classes.optOutIcon,
			'data-testid': 'consent-opt-out-icon',
			focusable: 'false',
			height: String(OPT_OUT_ICON.height),
			viewBox: OPT_OUT_ICON.viewBox,
			width: String(OPT_OUT_ICON.width),
		},
		OPT_OUT_ICON.paths.map((path) => h('path', { d: path.d, fill: path.fill }))
	);
};

/** Where an envelope link sits, which picks its test id. */
type SessionPlace = 'banner' | 'required';

/**
 * One envelope link, by kind and place, in the contract-2 DOM every
 * framework shares: the notice at collection a link, the signal a status
 * line, the settings link and Close a bare button, a right a button with
 * its status.
 */
const sessionLink = function sessionLink(
	model: PromptView,
	session: PromptSession,
	link: PromptSessionLink,
	place: SessionPlace
): VElement {
	const label = link.lang
		? h('span', langAttributes(link.lang), link.label)
		: link.label;
	const attrs = bound(model.parts.rightLink, {
		'data-inth-carrier': link.carrier,
		'data-inth-control': link.control,
		'data-testid':
			place === 'required'
				? `consent-control-${link.control}`
				: `consent-banner-right-link-${link.control}`,
	});
	const content = [label, link.optOutIcon ? optOutIcon(session) : null];
	if (link.kind === 'notice') {
		return h('a', { ...attrs, href: link.href }, content);
	}
	if (link.kind === 'status') {
		return h(
			'output',
			{
				'data-inth-control': link.control,
				'data-testid': 'consent-control-signal-status',
			},
			label
		);
	}
	const button = h('button', { ...attrs, type: 'button' }, content);
	if (link.kind !== 'right') {
		return button;
	}
	return h(
		'span',
		{},
		button,
		link.status
			? h(
					'output',
					{ 'data-testid': `consent-control-status-${link.control}` },
					' ',
					link.status
				)
			: null
	);
};

/**
 * The links a contract-2 envelope requires on every page (§4.2), fixed to
 * the page whatever else is open, or nothing when it requires none.
 *
 * @param model - From `resolveSessionPromptModel`.
 */
export const renderRequiredLinks = function renderRequiredLinks(
	model: SessionPromptModel,
	bannerOpen: boolean = model.session.banner
): VElement | null {
	const { session } = model;
	if (session.required.length === 0) {
		return null;
	}
	return h(
		'nav',
		{
			[BANNER_OPEN_ATTRIBUTE]: flag(bannerOpen),
			[SESSION_BANNER_ATTRIBUTE]: 'true',
			'aria-label': session.requiredLabel,
			class: session.classes.required || undefined,
			'data-testid': 'consent-persistent-links',
			dir: session.dir,
			lang: session.language,
		},
		session.required.map((link) =>
			sessionLink(model, session, link, 'required')
		)
	);
};

/**
 * The prompt's root, overlay, shell and card for one state.
 *
 * @param model - From `resolvePromptModel`.
 * @param state - The layout, expansion and options.
 */
// oxlint-disable-next-line complexity, max-lines-per-function -- The prompt's markup in one place, as React's surface renders it.
export const renderPrompt = function renderPrompt(
	model: PromptView,
	state: PromptViewState
): VElement {
	const { layout, ids } = state;
	const { classNames, labels, parts } = model;
	const { surface } = classNames;
	const presentation = classNames[model.presentation];
	const expandClasses = classNames.expand;
	const allInOne = layout.flow === 'all-in-one';
	const bar = layout.type === 'banner' || layout.type === 'pill';
	const asSettings = state.reopened === true;
	const expanded = !allInOne && (state.expanded || asSettings);
	const barCollapsed = bar && !expanded;
	const optionsOpen = allInOne || expanded;
	const notice = model.variant === 'notice';
	// Contract 2: the envelope's footer, links box and markers.
	const { session } = model;

	const expandButton = (
		label: VChild,
		inBar: boolean,
		control?: string
	): VElement => {
		const aria = {
			'aria-controls': inBar ? undefined : ids.panel,
			'aria-expanded': bool(expanded),
		};
		if (notice) {
			// The notice's rights action reads as a link (VIS-02).
			return h(
				'button',
				bound(parts.rightLink, {
					...aria,
					// Held and replayed like Customize: it opens the rights in
					// place.
					'data-action': 'customize',
					// Contract 2: the control it stands for, for the render check.
					'data-inth-control': control,
					'data-testid': 'consent-banner-right-link-opt-out',
					type: 'button',
				}),
				label
			);
		}
		return consentButton(model, 'customize', label as string, aria);
	};

	// The envelope's footer, in its groups and order, each button bound to the
	// control it presses; a `weight: 'equal'` group shares one look and size.
	const sessionRow = (
		current: PromptSession,
		layer: 'first' | 'settings',
		inBar: boolean
	): VChild[] =>
		current.footers[layer].map((group) => {
			const buttons = group.actions
				// A notice's Customize is its own action (the notice action).
				.filter(
					(entry) => !(entry.action === 'customize' && (allInOne || notice))
				)
				.map((entry) => {
					const customize = entry.action === 'customize';
					return consentButton(
						model,
						entry.action,
						entry.label,
						{
							'aria-controls': customize && !inBar ? ids.panel : undefined,
							'aria-expanded': customize ? bool(expanded) : undefined,
							'data-inth-control': entry.control,
							...langAttributes(entry.lang),
						},
						entry.button
					);
				});
			if (buttons.length < 2) {
				return buttons[0];
			}
			return h(
				'div',
				{
					...bound(parts.actionGroup, {
						'data-testid': 'consent-banner-footer-sub-group',
					}),
					class:
						[parts.actionGroup.class, group.equal ? current.classes.equal : '']
							.filter(Boolean)
							.join(' ') || undefined,
				},
				...buttons
			);
		});

	// The notice's action, labelled from the policy. It opens the rights in
	// place, and leaves once they show.
	const noticeAction = (inBar: boolean): VChild => {
		const action = session.noticeAction;
		if (!action || optionsOpen) {
			return null;
		}
		const label = action.label.lang
			? h(
					'span',
					{ dir: action.label.dir, lang: action.label.lang },
					action.label.text
				)
			: action.label.text;
		return expandButton(label, inBar, action.control);
	};

	const { settings } = session;
	let footer: VChild;
	if (asSettings && !settings.hasSave) {
		// US settings apply as options are pressed: Done only closes.
		footer = h(
			'button',
			{
				class: settings.doneButton.class,
				'data-mode': settings.doneButton.mode,
				'data-size': model.noStyle ? undefined : 'small',
				'data-testid': 'consent-banner-done-button',
				'data-variant': settings.doneButton.variant,
				style: settings.doneButton.style,
				type: 'button',
			},
			settings.done
		);
	} else if (asSettings) {
		footer = sessionRow(session, 'settings', false);
	} else {
		footer =
			optionsOpen && !notice
				? sessionRow(session, 'settings', false)
				: [noticeAction(false), sessionRow(session, 'first', false)];
	}

	const tag = consentTag(model);
	const scroll = h(
		'div',
		{
			class: cx(model, expandClasses.scroll),
			'data-testid': 'consent-banner-body',
		},
		state.panel
	);
	const status = h(
		'output',
		{
			'aria-atomic': 'true',
			'aria-live': 'polite',
			class: cx(model, surface.visuallyHidden),
			'data-testid': 'consent-banner-status',
		},
		state.status
	);

	// The collapsed Banner's buttons.
	const barActions: VChild = [
		noticeAction(true),
		sessionRow(session, 'first', true),
	];

	const closeIcon = (): VElement =>
		raw(
			'svg',
			{
				'aria-hidden': 'true',
				fill: 'none',
				height: '16',
				stroke: 'currentColor',
				'stroke-linecap': 'round',
				'stroke-linejoin': 'round',
				'stroke-width': '2',
				viewBox: '0 0 24 24',
				width: '16',
			},
			CLOSE_ICON
		);

	// Reopened settings can always close without a choice; otherwise Close
	// appears only when the site's presentation asks for it (§11).
	const close = session?.close;
	let closeButton: VElement | null = null;
	if (asSettings) {
		closeButton = h(
			'button',
			{
				'aria-label': settings.closeLabel,
				class: cx(model, surface.close),
				'data-testid': 'consent-banner-settings-close',
				type: 'button',
			},
			closeIcon()
		);
	} else if (close) {
		closeButton = h(
			'button',
			{
				'aria-label': close.label.text,
				class: cx(model, surface.close),
				'data-inth-control': close.control,
				'data-testid': 'consent-banner-close',
				dir: close.label.dir,
				lang: close.label.lang,
				type: 'button',
			},
			closeIcon()
		);
	}

	const shownTitle = asSettings ? settings.title : labels.title;
	const shownDescription = asSettings
		? (settings.intro ?? '')
		: labels.description;
	const titleLangAttrs = asSettings ? {} : langAttributes(session?.titleLang);
	const descriptionAttrs: VAttributes = asSettings
		? {}
		: {
				'data-inth-carrier': session?.descriptionCarrier,
				...langAttributes(session?.descriptionLang),
			};

	// Under the head: the side Drawer's body or the in-place panel.
	let optionsArea: VChild;
	if (allInOne) {
		optionsArea = h(
			'div',
			bound(parts.body, {
				'data-testid': 'consent-banner-expand-panel',
			}),
			scroll,
			tag ? h('div', { class: cx(model, presentation.tagSlot) }, tag) : null
		);
	} else {
		optionsArea = h(
			'div',
			bound(parts.expand, {
				'data-open': bool(expanded),
				'data-testid': 'consent-banner-expand-panel',
				id: ids.panel,
				inert: flag(!expanded),
			}),
			h('div', { class: cx(model, expandClasses.inner) }, scroll)
		);
	}

	let body: VChild;
	if (barCollapsed) {
		body = [
			h(
				'h2',
				bound(parts.barTitle, {
					'data-testid': 'consent-banner-title',
					id: ids.title,
					...titleLangAttrs,
				}),
				shownTitle
			),
			h(
				'div',
				{ class: cx(model, presentation.row) },
				h(
					'p',
					bound(parts.barText, {
						'data-testid': 'consent-banner-description',
						...descriptionAttrs,
					}),
					labels.barDescription,
					legalLinks(model, model.barLinks)
				),
				h(
					'div',
					bound(parts.barActions, {
						'data-testid': 'consent-banner-footer',
					}),
					barActions
				),
				// The × ends the row, after the actions, with no wrapper.
				closeButton
			),
			status,
		];
	} else {
		body = [
			h(
				'div',
				bound(parts.header, { 'data-testid': 'consent-banner-header' }),
				h(
					'h2',
					bound(parts.title, {
						'data-testid': 'consent-banner-title',
						id: ids.title,
						...titleLangAttrs,
					}),
					shownTitle
				),
				h(
					'p',
					bound(parts.description, {
						'data-testid': 'consent-banner-description',
						...descriptionAttrs,
					}),
					shownDescription,
					legalLinks(model, model.links)
				),
				// The × is the header's last child, in its top corner.
				closeButton
			),
			optionsArea,
			status,
			h(
				'div',
				bound(parts.footer, { 'data-testid': 'consent-banner-footer' }),
				footer
			),
		];
	}

	return h(
		'div',
		bound(parts.root, {
			// Contract 2: the root follows its session, not the snapshot.
			[SESSION_BANNER_ATTRIBUTE]: session ? 'true' : undefined,
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			'data-animation': model.disableAnimation ? 'off' : undefined,
			'data-blocking': layout.blocking ? 'true' : undefined,
			// The envelope offers Close or reopened settings: the text leaves room for its ×.
			'data-close': close || asSettings ? 'true' : undefined,
			// Contract 2: the envelope's container as placed on desktop
			// (`card-start`, `drawer-end`…), for CSS and tests.
			'data-container': session?.container,
			'data-edge-style': layout.edgeStyle,
			'data-entry':
				state.lateEntry === true && !model.disableAnimation
					? 'late'
					: 'immediate',
			'data-expanded': expanded ? 'true' : undefined,
			'data-flow': layout.flow,
			// The policy a held tap was made under: the replay drops a tap
			// for another model or prompt than the one that resolves.
			'data-model': session ? undefined : model.rule.model,
			'data-placement': layout.placement,
			'data-prompt': model.rule.prompt,
			'data-reopened': asSettings ? 'true' : undefined,
			// The prompt has no exit animation, so it is always open.
			'data-state': 'open',
			'data-testid': 'consent-banner-root',
			'data-variant': model.variant,
			dir: model.textDirection,
			// A prompt whose choice is in flight takes no input (PERM-05).
			inert: flag(state.frozen === true),
			// Contract 2: the surface is in the session's language (§5.4).
			lang: session?.language,
		}),
		layout.blocking
			? h(
					'div',
					bound(parts.overlay, {
						'aria-hidden': 'true',
						'data-testid': 'consent-banner-overlay',
					})
				)
			: null,
		h(
			'div',
			bound(parts.shell, {
				'aria-labelledby': layout.blocking ? ids.title : undefined,
				'aria-modal': layout.blocking ? 'true' : undefined,
				'data-testid': 'consent-banner-shell',
				role: layout.blocking ? 'dialog' : undefined,
			}),
			allInOne ? null : tag,
			h(
				'section',
				bound(parts.card, {
					'aria-labelledby': layout.blocking ? undefined : ids.title,
					'data-testid': 'consent-banner-card',
					// Blocking moves the dialog role to the shell (PERM-08).
					role: layout.blocking ? undefined : 'region',
					tabindex: '-1',
				}),
				body
			)
		)
	);
};

/**
 * The page's status region, which outlives the prompt so a choice is read
 * after it leaves (BNR-06). Rendered once; a controller owns it after.
 */
export const renderPageStatus = function renderPageStatus(
	model: Pick<PromptView, 'classNames'>
): VElement {
	return h('div', {
		class: model.classNames.surface.visuallyHidden,
		'data-testid': 'consent-banner-announcement',
	});
};
