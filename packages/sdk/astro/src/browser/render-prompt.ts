/**
 * The browser-rendered consent banner.
 *
 * Loaded only when a page owes a banner the server did not render: a
 * prerendered page in hosted or manifest mode, where the policy comes from
 * the visitor's own init. It builds the markup `prompt.astro` would have
 * produced, from the same model, into the spot `<ConsentBanner />` marked.
 * The spot also carries the stylesheet class names, so this chunk imports
 * no stylesheet of its own.
 */

import {
	applyExperimentAssignment,
	applyExperimentTheme,
} from '@inth/sdk/engine';
import type {
	ConsentExperiment,
	ConsentPresentation,
	ConsentSnapshot,
	LegalLinks,
} from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import type { Theme } from '@inth/sdk/ui/theme';
import type { SurfaceState } from '@inth/sdk/ui/utils/envelope-controller';
import { BANNER_OPEN_ATTRIBUTE } from '@inth/sdk/ui/utils/envelope-styles';
import { OPT_OUT_ICON } from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import type { PromptClassNames } from '../banner/class-names';
import {
	joinClasses,
	resolvePromptModel,
	resolveSessionPromptModel,
} from '../banner/prompt-model';
import type {
	PromptModel,
	PromptProps,
	PromptSession,
	PromptSessionLink,
	PromptSessionPlace,
} from '../banner/prompt-model';
import {
	PROMPT_SLOT_ATTRIBUTE,
	SESSION_BANNER_ATTRIBUTE,
} from '../banner/slot';
import { element, hiddenBanner, readSpot, renderBrandingTag } from './dom';

/** Site options the banner reads. */
export interface RenderPromptOptions {
	/** The integration's `experiment`, whose assigned arm is merged in. */
	experiment?: ConsentExperiment;
	presentation?: ConsentPresentation;
	legalLinks?: LegalLinks;
	/** The integration's `theme`, for `consentActions` and `slots`. */
	theme?: Theme;
	/** The integration's `disableAnimation`. */
	disableAnimation?: boolean;
}

/** What `<ConsentBanner />` leaves in its spot. */
export interface PromptSlotData {
	props: PromptProps;
	classNames: PromptClassNames;
}

const EMPTY_CLASS_NAMES: PromptClassNames = {
	actions: {},
	banner: {},
	branding: {},
	button: {},
};

export const readSlot = function readSlot(
	slot: HTMLElement,
	attribute = PROMPT_SLOT_ATTRIBUTE
): PromptSlotData {
	const parsed = readSpot(slot, attribute) as Partial<PromptSlotData> | null;
	return {
		classNames: { ...EMPTY_CLASS_NAMES, ...parsed?.classNames },
		props: parsed?.props ?? {},
	};
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** `lang` and `dir` for text kept in another language than the banner's (§5.4). */
const langAttributes = (lang: string | undefined) =>
	lang ? { dir: getTextDirection(lang), lang } : {};

/** The CPPA opt-out icon, in its official colours (§4.6). */
const optOutIcon = function optOutIcon(className: string): SVGSVGElement {
	const icon = document.createElementNS(SVG_NS, 'svg');
	icon.setAttribute('viewBox', OPT_OUT_ICON.viewBox);
	icon.setAttribute('width', String(OPT_OUT_ICON.width));
	icon.setAttribute('height', String(OPT_OUT_ICON.height));
	icon.setAttribute('aria-hidden', 'true');
	icon.setAttribute('focusable', 'false');
	icon.setAttribute('data-testid', 'consent-opt-out-icon');
	if (className) {
		icon.setAttribute('class', className);
	}
	for (const { d, fill } of OPT_OUT_ICON.paths) {
		const path = document.createElementNS(SVG_NS, 'path');
		path.setAttribute('d', d);
		path.setAttribute('fill', fill);
		icon.append(path);
	}
	return icon;
};

/**
 * One envelope link, by kind and place, in React's markup: the notice at
 * collection a link, the signal a status line, the settings link and Close
 * a bare button, a right a button with its status.
 */
const renderSessionLink = function renderSessionLink(
	model: PromptModel,
	session: PromptSession,
	link: PromptSessionLink,
	place: PromptSessionPlace
): HTMLElement {
	const label = element('span', langAttributes(link.lang), [link.label]);
	const attributes = {
		class: model.classes.rightLink,
		'data-inth-carrier': link.carrier,
		'data-inth-control': link.control,
		'data-testid':
			place === 'required'
				? `consent-control-${link.control}`
				: `consent-banner-right-link-${link.control}`,
		style: model.styles.rightLink,
	};
	const content = link.optOutIcon
		? [label, optOutIcon(session.optOutIconClass)]
		: [label];
	if (link.kind === 'notice') {
		return element('a', { ...attributes, href: link.href }, content);
	}
	if (link.kind === 'status') {
		return element(
			'output',
			{
				'data-inth-control': link.control,
				'data-testid': 'consent-control-signal-status',
			},
			[label]
		);
	}
	const button = element('button', { ...attributes, type: 'button' }, content);
	if (link.kind !== 'right') {
		return button;
	}
	return element('span', {}, [
		button,
		...(link.status
			? [
					element(
						'output',
						{ 'data-testid': `consent-control-status-${link.control}` },
						[' ', link.status]
					),
				]
			: []),
	]);
};

/** The banner's first-layer right links, objection switches and Close, in its links box. */
const renderSessionRights = function renderSessionRights(
	model: PromptModel,
	session: PromptSession,
	props: PromptProps
): HTMLElement {
	const links = session.links.map((link) =>
		renderSessionLink(model, session, link, 'banner')
	);
	const switches = session.switches.map((control) =>
		element(
			'button',
			{
				'aria-checked': String(control.checked),
				'aria-label': control.label,
				class: model.classes.switch || undefined,
				'data-inth-carrier': control.carrier,
				'data-inth-control': control.control,
				'data-size': props.noStyle ? undefined : 'small',
				'data-state': control.checked ? 'checked' : 'unchecked',
				'data-testid': `consent-banner-objection-${control.control}`,
				disabled: control.disabled ? '' : undefined,
				role: 'switch',
				type: 'button',
				...langAttributes(control.lang),
			},
			[
				element('span', { class: model.classes.switchTrack || undefined }, [
					element('span', { class: model.classes.switchThumb || undefined }),
				]),
			]
		)
	);
	const close = session.close
		? [renderSessionLink(model, session, session.close, 'banner')]
		: [];
	return element(
		'div',
		{
			class: model.classes.rights,
			'data-testid': 'consent-banner-links',
			style: model.styles.rights,
		},
		[...links, ...switches, ...close]
	);
};

/**
 * The links the envelope requires on every page (§4.2), in the rights
 * box's look, fixed to the page whatever else is open.
 */
const renderRequiredLinks = function renderRequiredLinks(
	model: PromptModel,
	session: PromptSession
): HTMLElement {
	return element(
		'nav',
		{
			[BANNER_OPEN_ATTRIBUTE]: session.banner ? '' : undefined,
			[SESSION_BANNER_ATTRIBUTE]: 'true',
			'aria-label': session.requiredLabel,
			class: session.requiredClass || undefined,
			'data-testid': 'consent-persistent-links',
			dir: session.dir,
			lang: model.language,
		},
		session.required.map((link) =>
			renderSessionLink(model, session, link, 'required')
		)
	);
};

const renderFooter = function renderFooter(
	model: PromptModel,
	props: PromptProps
): HTMLElement {
	const children: HTMLElement[] = [];
	const { session } = model;
	if (
		session &&
		(session.links.length + session.switches.length > 0 || session.close)
	) {
		children.push(renderSessionRights(model, session, props));
	}
	if (model.rights.length > 0) {
		children.push(
			element(
				'div',
				{
					class: model.classes.rights,
					'data-testid': 'consent-banner-rights',
					style: model.styles.rights,
				},
				model.rights.map(({ right, label }) =>
					element(
						'button',
						{
							class: model.classes.rightLink,
							'data-action': 'right',
							'data-inth-action': 'customize',
							'data-right': right,
							'data-testid': `consent-banner-right-link-${right}`,
							style: model.styles.rightLink,
							type: 'button',
						},
						[label]
					)
				)
			)
		);
	}
	for (const [index, group] of model.actionGroups.entries()) {
		children.push(
			element(
				'div',
				{
					class:
						session?.equalGroup === index
							? joinClasses(model.classes.actionGroup, session.equalClass)
							: model.classes.actionGroup,
					'data-direction': model.direction,
					'data-fill': model.shouldFill ? 'true' : undefined,
					'data-testid': 'consent-banner-footer-sub-group',
					style: model.styles.actionGroup,
				},
				group.map(
					({ action, className, control, label, lang, mode, style, variant }) =>
						element(
							'button',
							{
								class: className,
								'data-action': action,
								'data-inth-action': session ? undefined : action,
								'data-inth-control': control,
								'data-mode': mode,
								'data-size': props.noStyle ? undefined : 'small',
								'data-testid': `consent-banner-${action}-button`,
								'data-variant': variant,
								style,
								type: 'button',
								...langAttributes(lang),
							},
							[label]
						)
				)
			)
		);
	}
	return element(
		'div',
		{
			class: model.classes.footer,
			'data-direction': model.direction,
			'data-fill': model.shouldFill ? 'true' : undefined,
			'data-split': model.split ? 'true' : undefined,
			'data-testid': 'consent-banner-footer',
			style: model.styles.footer,
		},
		children
	);
};

/**
 * The legal links after the description, in the shape of the React
 * banner's `InlineLegalLinks`: a space first, and a comma inside every link
 * but the last, followed by a space outside it.
 */
const renderLegalLinks = function renderLegalLinks(
	model: PromptModel
): HTMLElement {
	return element('span', {}, [
		' ',
		...model.legalLinks.map((link) =>
			element('span', {}, [
				element(
					'a',
					{
						class: model.classes.legalLink || undefined,
						'data-testid': `consent-banner-legal-link-${link.key}`,
						href: link.href,
						rel: link.rel,
						target: link.target,
					},
					[link.separated ? `${link.label},` : link.label]
				),
				...(link.separated ? [' '] : []),
			])
		),
	]);
};

/** The banner's markup for a model, with its branding tag. */
const buildBanner = function buildBanner(
	model: PromptModel,
	slot: PromptSlotData,
	theme: Theme | undefined,
	branding: ConsentSnapshot['branding']
): HTMLElement[] {
	const { props } = slot;
	const description = element(
		'div',
		{
			class: model.classes.description,
			'data-context': 'banner',
			'data-inth-carrier': model.session?.descriptionCarrier,
			'data-testid': 'consent-banner-description',
			style: model.styles.description,
			...langAttributes(model.session?.descriptionLang),
		},
		[
			model.copy.description,
			...(model.legalLinks.length > 0 ? [renderLegalLinks(model)] : []),
		]
	);
	const header = element(
		'div',
		{
			class: model.classes.header,
			'data-testid': 'consent-banner-header',
			style: model.styles.header,
		},
		[
			element(
				'h2',
				{
					class: model.classes.title,
					'data-testid': 'consent-banner-title',
					style: model.styles.title,
					...langAttributes(model.session?.titleLang),
				},
				[model.copy.title]
			),
			description,
		]
	);
	const card = element(
		'div',
		{
			'aria-label': model.copy.title,
			'aria-modal': model.blocking ? 'true' : undefined,
			class: model.classes.card,
			'data-testid': 'consent-banner-card',
			role: model.blocking ? 'dialog' : 'region',
			style: model.styles.card,
			tabindex: '-1',
		},
		[header, renderFooter(model, props)]
	);
	const brandingTag = renderBrandingTag(
		{
			branding,
			hide: props.hideBranding,
			noStyle: props.noStyle,
			styles: slot.classNames.branding,
			surface: 'banner',
			theme,
		},
		model.copy.securedBy
	);
	const root = element(
		'div',
		{
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			class: model.classes.root,
			'data-blocking': model.blocking ? 'true' : undefined,
			'data-container': model.session?.container,
			'data-model': model.model,
			'data-position': model.position,
			'data-prompt': model.session?.prompt ?? model.prompt,
			'data-testid': 'consent-banner-root',
			'data-variant': model.variant,
			dir: model.textDirection,
			lang: model.language,
			style: model.styles.root,
		},
		[
			element(
				'div',
				{ class: model.classes.cardShell },
				brandingTag ? [brandingTag, card] : [card]
			),
		]
	);
	return hiddenBanner(
		root,
		model.blocking
			? element('div', {
					'aria-hidden': 'true',
					class: model.classes.overlay,
					'data-testid': 'consent-banner-overlay',
					style: model.styles.overlay,
				})
			: null
	);
};

/**
 * Build the banner for a snapshot, without inserting it.
 *
 * @param slot - The props and class names `<ConsentBanner />` left.
 * @param options - The site options the banner reads.
 * @returns The overlay (blocking banners only) followed by the banner root.
 */
export const buildPrompt = function buildPrompt(
	snapshot: ConsentSnapshot,
	slot: PromptSlotData,
	options: RenderPromptOptions
): HTMLElement[] {
	const { props } = slot;
	// The assigned arm rides on the host presentation and theme, as in
	// `prompt.astro`.
	const theme = applyExperimentTheme(
		options.theme,
		options.experiment,
		snapshot.experiment
	);
	const model = resolvePromptModel({
		classNames: slot.classNames,
		disableAnimation: options.disableAnimation,
		legalLinks: options.legalLinks,
		presentation: applyExperimentAssignment(
			options.presentation,
			options.experiment,
			snapshot.experiment
		),
		props,
		snapshot,
		theme,
	});
	return buildBanner(model, slot, theme, snapshot.branding);
};

/**
 * Build the banner and the required links for a contract-2 session's
 * surface state, without inserting them: the same banner markup, from the
 * envelope (impl/sdk.md §4.2). The banner comes back hidden, as
 * {@link buildPrompt}'s.
 *
 * @returns Each part, or `null` when it has nothing to show.
 */
export const buildSessionPrompt = function buildSessionPrompt(
	state: SurfaceState,
	slot: PromptSlotData,
	options: RenderPromptOptions & {
		branding: ConsentSnapshot['branding'];
	}
): { banner: HTMLElement | null; required: HTMLElement | null } {
	const model = resolveSessionPromptModel({
		classNames: slot.classNames,
		disableAnimation: options.disableAnimation,
		legalLinks: options.legalLinks,
		props: slot.props,
		state,
		theme: options.theme,
	});
	const session = model?.session;
	if (!(model && session)) {
		return { banner: null, required: null };
	}
	const [banner] = session.banner
		? buildBanner(model, slot, options.theme, options.branding)
		: [];
	banner?.setAttribute(SESSION_BANNER_ATTRIBUTE, 'true');
	return {
		banner: banner ?? null,
		required:
			session.required.length > 0 ? renderRequiredLinks(model, session) : null,
	};
};

/**
 * Render the banner into the first spot `<ConsentBanner />` left for it.
 *
 * @param options - The site options the banner reads.
 * @returns `true` when a banner was inserted.
 */
export const renderPromptIntoSlot = function renderPromptIntoSlot(
	snapshot: ConsentSnapshot,
	options: RenderPromptOptions
): boolean {
	const slot = document.querySelector<HTMLElement>(
		`[${PROMPT_SLOT_ATTRIBUTE}]`
	);
	if (!slot) {
		return false;
	}
	slot.replaceWith(...buildPrompt(snapshot, readSlot(slot), options));
	return true;
};
