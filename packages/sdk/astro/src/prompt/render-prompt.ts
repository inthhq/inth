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
import type { SurfaceRowView } from '@inth/sdk/ui/utils/envelope-controller';
import { BANNER_OPEN_ATTRIBUTE } from '@inth/sdk/ui/utils/envelope-styles';
import { OPT_OUT_ICON } from '@inth/sdk/ui/utils/opt-out-icon';

import { SESSION_BANNER_ATTRIBUTE } from '../banner/prompt-slot.model';
import { h, raw } from '../parts/vnode.model';
import type { VAttributes, VChild, VElement } from '../parts/vnode.model';
import type { PromptButton, PromptView, SummaryAction } from './prompt.model';
import type {
	PromptSession,
	PromptSessionLink,
	SessionPromptModel,
} from './session-prompt.model';

/** The prompt's live state. */
export interface PromptViewState {
	/** The layout that applies: desktop, or phone under `PHONE_LAYOUT_QUERY`. */
	layout: ResolvedConsentLayout;
	/** `'leaving'` plays the exit and takes no input (PERM-05). */
	phase: 'shown' | 'leaving';
	/** The session's expanded flag, ignored all-in-one. */
	expanded: boolean;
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

/** The "Consent by [INTH]" tag (BNR-11). */
const consentTag = function consentTag(model: PromptView): VElement | null {
	const { tag } = model;
	if (!tag) {
		return null;
	}
	const { surface } = model.classNames;
	return h(
		'a',
		bound(tag.binding, {
			'data-branding': tag.brand,
			'data-testid': 'consent-banner-branding',
			href: tag.href,
			rel: 'noreferrer',
			target: '_blank',
		}),
		h('span', {}, tag.securedBy),
		brandMark(tag.brand, cx(model, surface.tagMark)),
		h(
			'span',
			{ class: cx(model, surface.visuallyHidden) },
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
	const label = h('span', langAttributes(link.lang), link.label);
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

/** A control's label: its text, in a `span` with `lang` and `dir` when kept in another language (§5.4). */
const controlLabel = (link: { label: string; lang?: string }): VChild =>
	link.lang ? h('span', langAttributes(link.lang), link.label) : link.label;

/** A first-layer right link or Close, as React's `SessionRightLink` renders it. */
const bannerLink = function bannerLink(
	model: PromptView,
	session: PromptSession,
	link: PromptSessionLink
): VElement {
	return h(
		'button',
		bound(model.parts.rightLink, {
			// The early-tap script holds a tap on it as Customize.
			'data-action': 'right',
			'data-inth-control': link.control,
			'data-inth-rights': session.rights,
			'data-testid': `consent-banner-right-link-${link.control}`,
			type: 'button',
		}),
		controlLabel(link),
		link.optOutIcon ? optOutIcon(session) : null
	);
};

/**
 * The open banner's first-layer right links (with their status once
 * exercised), objection switches and Close, in its links box
 * (`consent-banner-links`), or nothing.
 */
const sessionLinksBox = function sessionLinksBox(
	model: PromptView,
	session: PromptSession
): VElement | null {
	if (session.links.length + session.switches.length === 0 && !session.close) {
		return null;
	}
	const { objection } = session.classes;
	return h(
		'div',
		{ 'data-testid': 'consent-banner-links' },
		session.links.map((link) =>
			h(
				'span',
				{},
				bannerLink(model, session, link),
				link.status
					? h(
							'output',
							{ 'data-testid': `consent-control-status-${link.control}` },
							' ',
							link.status
						)
					: null
			)
		),
		session.switches.map((control) =>
			h(
				'button',
				{
					'aria-checked': bool(control.checked),
					'aria-label': control.label,
					class: objection.root || undefined,
					'data-disabled': control.disabled ? '' : undefined,
					'data-inth-carrier': control.carrier,
					'data-inth-control': control.control,
					'data-size': model.noStyle ? undefined : 'small',
					'data-slot': 'switch',
					'data-state': control.checked ? 'checked' : 'unchecked',
					'data-testid': `consent-banner-objection-${control.control}`,
					disabled: flag(control.disabled),
					role: 'switch',
					type: 'button',
				},
				h(
					'span',
					{ class: objection.track || undefined, 'data-slot': 'switch-track' },
					h('span', {
						class: objection.thumb || undefined,
						'data-slot': 'switch-thumb',
					})
				)
			)
		),
		session.close ? bannerLink(model, session, session.close) : null
	);
};

/**
 * The settings rows a contract-2 session shows in place, as React's
 * `SessionCategoryRows` renders them: each purpose with its nested
 * operation, separate and step rows, then objection switches.
 *
 * @param model - From `resolveSessionPromptModel`.
 * @param idPrefix - The prompt's id prefix.
 */
export const renderSessionRows = function renderSessionRows(
	model: SessionPromptModel,
	idPrefix: string
): VChild {
	const { session, classNames } = model;
	const choices = classNames.dialog;
	const group = cx(model, classNames.expand.group);
	const note = session.staleNote
		? h(
				'output',
				{
					class: cx(model, choices.note),
					'data-testid': 'consent-banner-stale',
				},
				session.staleNote
			)
		: null;
	if (session.rows.length === 0) {
		return note;
	}
	const langOf = (lang: string | undefined) =>
		lang === undefined || lang === session.language ? undefined : lang;
	const row = (view: SurfaceRowView): VElement => {
		const nameId = `${idPrefix}-row-${view.id.replace(/[^\w-]/gu, '-')}`;
		const descriptionId = `${nameId}-description`;
		const noteId = `${nameId}-note`;
		const describedBy =
			[view.description ? descriptionId : '', view.note ? noteId : '']
				.filter(Boolean)
				.join(' ') || undefined;
		return h(
			'div',
			{
				class: cx(model, choices.category),
				'data-category': view.id,
				'data-testid': `consent-widget-accordion-item-${view.id}`,
			},
			h(
				'div',
				{ class: cx(model, choices.categoryRow) },
				h(
					'div',
					{ class: cx(model, choices.categoryText) },
					h(
						'span',
						{
							class: cx(model, choices.categoryName),
							id: nameId,
							lang: langOf(view.lang),
						},
						view.title
					),
					view.description
						? h(
								'span',
								{
									class: cx(model, choices.categoryDescription),
									'data-testid': `consent-widget-description-${view.id}`,
									id: descriptionId,
									lang: langOf(view.descriptionLang),
								},
								view.description
							)
						: null,
					view.note
						? h(
								'span',
								{
									class: cx(model, choices.categoryDescription),
									'data-testid': `consent-widget-note-${view.id}`,
									id: noteId,
									lang: langOf(view.noteLang),
								},
								view.note
							)
						: null
				),
				h('button', {
					'aria-checked': bool(view.checked),
					'aria-describedby': describedBy,
					'aria-label': view.title,
					class: cx(model, choices.switch),
					'data-inth-control': view.id,
					'data-state': view.checked ? 'checked' : 'unchecked',
					'data-testid': `consent-widget-switch-${view.id}`,
					disabled: flag(view.disabled),
					role: 'switch',
					type: 'button',
				})
			),
			view.children.length > 0
				? h(
						'div',
						{
							class: group,
							'data-testid': `consent-widget-nested-${view.id}`,
						},
						view.children.map(row)
					)
				: null
		);
	};
	return h(
		'div',
		{ class: group, 'data-testid': 'consent-banner-category-group' },
		note,
		session.rows.map(row)
	);
};

/**
 * The links a contract-2 envelope requires on every page (§4.2), fixed to
 * the page whatever else is open, or nothing when it requires none.
 *
 * @param model - From `resolveSessionPromptModel`.
 */
export const renderRequiredLinks = function renderRequiredLinks(
	model: SessionPromptModel
): VElement | null {
	const { session } = model;
	if (session.required.length === 0) {
		return null;
	}
	return h(
		'nav',
		{
			[BANNER_OPEN_ATTRIBUTE]: flag(session.banner),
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
 * @param state - The layout, phase, expansion and options.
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
	const bar = layout.type === 'banner';
	const expanded = !allInOne && state.expanded;
	const barCollapsed = bar && !expanded;
	const optionsOpen = allInOne || expanded;
	const notice = model.variant === 'notice';
	// Contract 2: the envelope's footer, links box and markers.
	const { session } = model;

	const expandButton = (label: string, inBar: boolean): VElement => {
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
					'data-testid': 'consent-banner-right-link-opt-out',
					type: 'button',
				}),
				label
			);
		}
		return consentButton(model, 'customize', label, aria);
	};
	const okButton = consentButton(model, 'dismiss', labels.ok);
	const saveButton = consentButton(model, 'save', labels.save);
	const actionGroup = (...children: VChild[]) =>
		h(
			'div',
			bound(parts.actionGroup, {
				'data-testid': 'consent-banner-footer-sub-group',
			}),
			...children
		);
	// The policy's first-layer actions, in the host's order (React's
	// `summaryButton`). A notice's opt-out link and OK are not among them.
	const summaryButton = (action: SummaryAction, inBar: boolean): VElement => {
		if (action === 'reject') {
			return consentButton(model, 'reject', labels.reject);
		}
		if (action === 'accept') {
			return consentButton(model, 'accept', labels.accept);
		}
		return expandButton(inBar ? labels.expandBar : labels.expand, inBar);
	};

	// Every presentation, the collapsed Banner included, keeps the host's
	// groups and their `consentBannerFooterSubGroup` slot.
	const summaryRow = (inBar: boolean): VChild[] =>
		model.summaryGroups.map((group) => {
			const buttons = group.map((action) => summaryButton(action, inBar));
			return group.length > 1 ? actionGroup(...buttons) : buttons[0];
		});

	// Contract 2: the envelope's footer, in its groups and order, each
	// button bound to the control it presses; a `weight: 'equal'` group
	// shares one look and size (§4.6). Customize opens the choices in
	// place, and all-in-one shows them already.
	const sessionRow = (
		current: PromptSession,
		layer: 'first' | 'settings',
		inBar: boolean
	): VChild[] =>
		current.footers[layer].map((group) => {
			const buttons = group.actions
				.filter((entry) => !(entry.action === 'customize' && allInOne))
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

	let footer: VChild;
	if (session) {
		footer = sessionRow(session, optionsOpen ? 'settings' : 'first', false);
	} else if (optionsOpen) {
		footer = notice
			? okButton
			: [
					actionGroup(
						consentButton(model, 'reject', labels.rejectExpanded),
						consentButton(model, 'accept', labels.acceptExpanded)
					),
					saveButton,
				];
	} else if (notice) {
		footer = [expandButton(labels.expand, false), okButton];
	} else {
		footer = summaryRow(false);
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
	let barActions: VChild;
	if (session) {
		barActions = sessionRow(session, 'first', true);
	} else if (notice) {
		barActions = [expandButton(labels.expandBar, true), okButton];
	} else {
		barActions = summaryRow(true);
	}

	// Contract 2: the first layer's rights, objection switches and Close.
	const sessionLinks = session ? sessionLinksBox(model, session) : null;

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
					...langAttributes(session?.titleLang),
				}),
				labels.title
			),
			h(
				'div',
				{ class: cx(model, presentation.row) },
				h(
					'p',
					bound(parts.barText, {
						'data-inth-carrier': session?.descriptionCarrier,
						'data-testid': 'consent-banner-description',
						...langAttributes(session?.descriptionLang),
					}),
					labels.barDescription,
					legalLinks(model, model.barLinks)
				),
				sessionLinks,
				h(
					'div',
					bound(parts.barActions, {
						'data-testid': 'consent-banner-footer',
					}),
					barActions
				)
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
						...langAttributes(session?.titleLang),
					}),
					labels.title
				),
				h(
					'p',
					bound(parts.description, {
						'data-inth-carrier': session?.descriptionCarrier,
						'data-testid': 'consent-banner-description',
						...langAttributes(session?.descriptionLang),
					}),
					labels.description,
					legalLinks(model, model.links)
				),
				sessionLinks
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
			// Contract 2: the envelope's container as placed on desktop
			// (`card-start`, `drawer-end`…), for CSS and tests.
			'data-container': session?.container,
			'data-edge-style': layout.edgeStyle,
			'data-expanded': expanded ? 'true' : undefined,
			'data-flow': layout.flow,
			// The policy a held tap was made under: the replay drops a tap
			// for another model or prompt than the one that resolves.
			'data-model': session ? undefined : model.rule.model,
			'data-placement': layout.placement,
			'data-prompt': model.rule.prompt,
			'data-state': state.phase === 'leaving' ? 'closed' : 'open',
			'data-testid': 'consent-banner-root',
			'data-variant': model.variant,
			dir: model.textDirection,
			// A prompt on its way out takes no input (PERM-05).
			inert: flag(state.phase === 'leaving'),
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
