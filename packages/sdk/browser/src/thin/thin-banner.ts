/**
 * Compact Shadow DOM first-layer choice banner for the thin `inth.js` shell.
 *
 * Keeps default `card` styling inline (~2.7 kB) while accepting an optional
 * on-demand `layoutPack` (`inth.layouts.js`) for `banner`, `pill`, or `drawer`.
 *
 * @packageDocumentation
 * @internal
 */

import type { LegalLinks } from '@inth/sdk-core';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';

import type { ConsentUIOptions } from '../consent-client.model';
import { baseCss, classes } from '../generated/thin-styles';
import { createUIRoot } from '../ui/create-ui-root';
import { securedByFor } from '../ui/secured-by';
import type { ThinContainerAsset, ThinContainerType } from './load-engine-file';
import { readWordingSlots } from './thin-init.model';
import type { ThinInitPayload } from './thin-init.model';

export interface ThinBannerHandle {
	readonly host: HTMLElement;
	readonly destroy: () => void;
}

export interface ThinBannerOptions {
	readonly container: ThinContainerAsset;
	readonly init: ThinInitPayload;
	readonly ui?: ConsentUIOptions;
	readonly legalLinks?: LegalLinks;
	readonly nonce?: string;
	readonly onAccept: () => void;
	readonly onReject: () => void;
	readonly onCustomize: () => void;
	readonly onClose?: () => void;
	readonly onPreloadEngine: () => void;
	readonly onPreloadPanel: () => void;
}

export type { ThinContainerType };

const RTL_LANGS = new Set(['ar', 'fa', 'he', 'ur', 'yi']);

const INTH_MARK_PATHS: readonly { d: string; evenOdd?: boolean }[] = [
	{
		d: 'M40.9164 0V8.26444H27.6933V26.7966H40.9164V35.0608H6.15594V26.7966H19.3788V8.26444H6.15594V0H40.9164Z',
	},
	{
		d: 'M72.1149 20.1264V0H80.0343V35.0608H74.2747L54.9798 14.8193V35.0608H47.0604V0H52.964L72.1149 20.1264Z',
	},
	{
		d: 'M71.36 41.6H88V89.6H0V41.6H61.12V31.04L71.36 41.6ZM6.15594 48.0891V56.4034H19.1784V83.2H27.4428V56.4034H40.5656V48.0891H6.15594ZM47.0603 48.1391V83.2H55.3247V70.2441H71.7531V83.2H80.0675V48.1391H71.7531V61.9797H55.3247V48.1391H47.0603Z',
		evenOdd: true,
	},
];

const textDirOf = (lang: string): 'ltr' | 'rtl' => {
	const primary = lang.toLowerCase().split('-')[0] ?? 'en';
	return RTL_LANGS.has(primary) ? 'rtl' : 'ltr';
};

/** Resolve which first-layer container type `/v1/consent/init` requests. */
export const resolveThinContainerType = (
	init: ThinInitPayload
): ThinContainerType => {
	const raw = init.policy?.presentation?.container?.type;
	if (raw === 'banner' || raw === 'pill' || raw === 'drawer') {
		return raw;
	}
	return 'card';
};

const resolveDrawerPlacement = (
	side: string | undefined,
	rawEdge: string,
	wantsBlock: boolean
) => {
	const desktopSide =
		side === 'top' || side === 'start' || side === 'end' ? side : 'bottom';
	const isPhone = typeof window !== 'undefined' && window.innerWidth <= 640;
	const activeSide =
		isPhone && (desktopSide === 'start' || desktopSide === 'end')
			? 'bottom'
			: desktopSide;
	return {
		blocking: wantsBlock,
		desktopPlacement: `drawer-${desktopSide}`,
		edgeStyle: rawEdge,
		placement: `drawer-${activeSide}`,
	};
};

const resolveCardPlacement = (
	rawPos: string | undefined,
	wantsBlock: boolean
) => {
	let pos: 'start' | 'end' | 'center' = 'start';
	if (rawPos === 'center') {
		pos = 'center';
	} else if (rawPos === 'end' || rawPos === 'bottom-right') {
		pos = 'end';
	}
	const placement = `card-${pos}`;
	return {
		blocking: wantsBlock || pos === 'center',
		desktopPlacement: placement,
		edgeStyle: 'inset',
		placement,
	};
};

const resolvePlacement = (
	type: ThinContainerType,
	init: ThinInitPayload
): {
	blocking: boolean;
	desktopPlacement: string;
	edgeStyle: string;
	placement: string;
} => {
	const presentation = init.policy?.presentation;
	const container = presentation?.container;
	const rawEdge = presentation?.edgeStyle === 'flush' ? 'flush' : 'inset';
	const wantsBlock = presentation?.block === true;
	if (type === 'banner' || type === 'pill') {
		const edge =
			container?.edge === 'top' || container?.position === 'top'
				? 'top'
				: 'bottom';
		const placement = `${type}-${edge}`;
		return {
			blocking: wantsBlock,
			desktopPlacement: placement,
			edgeStyle: type === 'pill' ? 'inset' : rawEdge,
			placement,
		};
	}
	if (type === 'drawer') {
		return resolveDrawerPlacement(container?.side, rawEdge, wantsBlock);
	}
	return resolveCardPlacement(container?.position, wantsBlock);
};

const el = function el(
	tag: string,
	attrs: Record<string, string | undefined>,
	...children: (Node | string | null | undefined)[]
): HTMLElement {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs)) {
		if (value !== undefined) {
			node.setAttribute(key, value);
		}
	}
	for (const child of children) {
		if (child !== null && child !== undefined) {
			node.append(child);
		}
	}
	return node;
};

const joinClasses = (...names: (string | undefined)[]): string =>
	names.filter(Boolean).join(' ');

const drawInthMark = (): SVGSVGElement => {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('aria-hidden', 'true');
	if (classes.surface.tagMark) {
		svg.setAttribute('class', classes.surface.tagMark);
	}
	svg.setAttribute('fill', 'none');
	svg.setAttribute('viewBox', '0 0 88 90');
	for (const path of INTH_MARK_PATHS) {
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

const collectLegalEntries = (
	init: ThinInitPayload,
	slots: Map<string, string>,
	configured: LegalLinks | undefined,
	barCollapsed: boolean
): {
	key: string;
	href: string;
	label: string;
	target: string;
	rel: string | undefined;
}[] => {
	const remote = init.envelopeInputs?.legalLinks;
	const candidates = [
		{
			fallback: 'Privacy Policy',
			href: configured?.privacyPolicy?.href ?? remote?.privacyPolicy,
			key: 'privacyPolicy',
			label:
				configured?.privacyPolicy?.label ?? slots.get('link.privacy-policy'),
			link: configured?.privacyPolicy,
		},
		...(barCollapsed
			? []
			: [
					{
						fallback: 'Cookie Policy',
						href: configured?.cookiePolicy?.href ?? remote?.cookiePolicy,
						key: 'cookiePolicy',
						label:
							configured?.cookiePolicy?.label ??
							slots.get('link.cookie-policy'),
						link: configured?.cookiePolicy,
					},
				]),
	];
	return candidates
		.filter((entry): entry is typeof entry & { href: string } =>
			Boolean(entry.href)
		)
		.map((entry) => {
			// As `resolveLegalLinkEntries` in `@inth/sdk-ui`: a new tab unless
			// the link sets `_self`, and `noopener noreferrer` only for a new tab.
			const target = entry.link?.target || '_blank';
			return {
				href: entry.href,
				key: entry.key,
				label: entry.label ?? entry.fallback,
				rel:
					entry.link?.rel ||
					(target === '_blank' ? 'noopener noreferrer' : undefined),
				target,
			};
		});
};

const buildLegalLinks = function buildLegalLinks(
	init: ThinInitPayload,
	slots: Map<string, string>,
	configured: LegalLinks | undefined,
	barCollapsed: boolean
): HTMLElement[] {
	const entries = collectLegalEntries(init, slots, configured, barCollapsed);
	if (entries.length === 0) {
		return [];
	}
	return [
		el(
			'span',
			{},
			' ',
			...entries.map((entry, idx) => {
				const separated = idx < entries.length - 1;
				return el(
					'span',
					{},
					el(
						'a',
						{
							class: classes.legalLinks.legalLink,
							'data-testid': `consent-banner-legal-link-${entry.key}`,
							href: entry.href,
							rel: entry.rel,
							target: entry.target,
						},
						entry.label,
						// Every thin-banner link opens a new tab: say so to
						// screen readers, and keep the comma out of the name.
						separated ? el('span', { 'aria-hidden': 'true' }, ',') : null,
						el(
							'span',
							{ class: classes.surface.visuallyHidden },
							' (opens in a new tab)'
						)
					),
					separated ? ' ' : null
				);
			})
		),
	];
};

const makeButton = function makeButton(params: {
	readonly action: 'accept' | 'reject' | 'customize';
	readonly control: string;
	readonly label: string;
	readonly mode: 'filled' | 'stroke';
	readonly variant: 'primary' | 'neutral';
	readonly testId: string;
	readonly onClick: () => void;
	readonly onIntent: () => void;
}): HTMLButtonElement {
	const button = el(
		'button',
		{
			'aria-expanded': params.action === 'customize' ? 'false' : undefined,
			class: classes.button.button,
			'data-action': params.action,
			'data-inth-control': params.control,
			'data-inth-early-tap': 'off',
			'data-mode': params.mode,
			'data-size': 'small',
			'data-testid': params.testId,
			'data-variant': params.variant,
			type: 'button',
		},
		params.label
	) as HTMLButtonElement;
	button.addEventListener('click', params.onClick);
	button.addEventListener('pointerover', params.onIntent, { once: true });
	button.addEventListener('focusin', params.onIntent, { once: true });
	return button;
};

const buildCloseButton = (
	slots: Map<string, string>,
	onClose: () => void
): HTMLElement => {
	const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	svg.setAttribute('aria-hidden', 'true');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('height', '16');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-width', '2');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('width', '16');
	const path = document.createElementNS(svg.namespaceURI, 'path');
	path.setAttribute('d', 'M18 6 6 18M6 6l12 12');
	svg.append(path);
	const button = el(
		'button',
		{
			'aria-label': slots.get('control.close') ?? 'Close',
			class: classes.surface.close,
			'data-inth-control': 'close',
			'data-testid': 'consent-banner-close',
			type: 'button',
		},
		svg
	);
	button.addEventListener('click', onClose);
	return button;
};

const buildBrandingTag = (
	init: ThinInitPayload,
	lang: string,
	containerClasses: Record<string, string>
): HTMLElement | null => {
	if (init.branding === 'none') {
		return null;
	}
	const host = typeof window === 'undefined' ? '' : window.location.hostname;
	const href = host ? `https://inth.com?ref=${host}` : 'https://inth.com';
	// As on the live tag: translated words take their language's direction.
	const securedBy = securedByFor(lang);
	return el(
		'a',
		{
			class: joinClasses(classes.surface.tag, containerClasses.tag),
			dir: securedBy ? textDirOf(lang) : 'ltr',
			href,
			rel: 'noreferrer',
			target: '_blank',
		},
		el('span', {}, securedBy ?? 'Consent by'),
		drawInthMark(),
		el(
			'span',
			{ class: classes.surface.visuallyHidden },
			'Inth (opens in a new tab)'
		)
	);
};

const buildFooterChildren = (
	options: ThinBannerOptions,
	slots: Map<string, string>,
	containerClasses: Record<string, string>
): HTMLElement[] => {
	const rejectOnFirstLayer =
		options.init.policy?.settings?.rejectOnFirstLayer !== false;
	const customizeBtn = makeButton({
		action: 'customize',
		control: 'settings-link',
		label: slots.get('control.settings-link') ?? 'Customize',
		mode: 'stroke',
		onClick: options.onCustomize,
		onIntent: options.onPreloadPanel,
		testId: 'consent-banner-customize-button',
		variant: 'primary',
	});
	const rejectBtn = rejectOnFirstLayer
		? makeButton({
				action: 'reject',
				control: 'reject-all',
				label: slots.get('control.reject-all') ?? 'Reject all',
				mode: 'stroke',
				onClick: options.onReject,
				onIntent: options.onPreloadEngine,
				testId: 'consent-banner-reject-button',
				variant: 'neutral',
			})
		: null;
	const acceptBtn = makeButton({
		action: 'accept',
		control: 'accept-all',
		label: slots.get('control.accept-all') ?? 'Accept all',
		mode: 'stroke',
		onClick: options.onAccept,
		onIntent: options.onPreloadEngine,
		testId: 'consent-banner-accept-button',
		variant: 'neutral',
	});
	return [
		customizeBtn,
		el(
			'div',
			{
				class: joinClasses(
					classes.surface.actionGroup,
					containerClasses.actionGroup
				),
				'data-testid': 'consent-banner-footer-sub-group',
			},
			rejectBtn,
			acceptBtn
		),
	];
};

const buildBodyChildren = (params: {
	readonly barCollapsed: boolean;
	readonly closeBtn: HTMLElement | null;
	readonly containerClasses: Record<string, string>;
	readonly description: HTMLElement;
	readonly footerChildren: HTMLElement[];
	readonly title: HTMLElement;
}): HTMLElement[] => {
	if (params.barCollapsed) {
		return [
			params.title,
			el(
				'div',
				{ class: params.containerClasses.row },
				params.description,
				el(
					'div',
					{
						class: params.containerClasses.actions,
						'data-testid': 'consent-banner-footer',
					},
					...params.footerChildren
				),
				params.closeBtn
			),
		];
	}
	return [
		el(
			'div',
			{
				class: joinClasses(classes.surface.head, params.containerClasses.head),
				'data-testid': 'consent-banner-header',
			},
			params.title,
			params.description,
			params.closeBtn
		),
		el(
			'div',
			{
				class: joinClasses(
					classes.surface.footer,
					params.containerClasses.footer
				),
				'data-testid': 'consent-banner-footer',
			},
			...params.footerChildren
		),
	];
};

const buildBannerRoot = (params: {
	readonly blocking: boolean;
	readonly bodyChildren: HTMLElement[];
	/** Whether the description has body text for a blocking dialog to read. */
	readonly described: boolean;
	readonly brandingTag: HTMLElement | null;
	readonly containerClasses: Record<string, string>;
	readonly desktopPlacement: string;
	readonly edgeStyle: string;
	readonly lang: string;
	readonly placement: string;
	readonly policyHash: string | undefined;
	readonly showClose: boolean;
}): HTMLElement => {
	const { blocking, containerClasses } = params;
	const scrim = blocking
		? el('div', {
				'aria-hidden': 'true',
				class: classes.surface.scrim,
				'data-testid': 'consent-banner-overlay',
			})
		: null;
	const shellAttrs = blocking
		? {
				// A blocking dialog reads its body as its description when it opens.
				'aria-describedby': params.described
					? 'inth-sess-b-description'
					: undefined,
				'aria-labelledby': 'inth-sess-b-title',
				'aria-modal': 'true',
				role: 'dialog',
			}
		: {};
	const cardAttrs = blocking
		? {}
		: {
				'aria-labelledby': 'inth-sess-b-title',
				role: 'region',
			};
	return el(
		'div',
		{
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			class: joinClasses(classes.surface.root, containerClasses.root),
			'data-blocking': blocking ? 'true' : undefined,
			'data-close': params.showClose ? 'true' : undefined,
			'data-container': params.desktopPlacement,
			'data-edge-style': params.edgeStyle,
			'data-entry': 'immediate',
			'data-flow': 'two-step',
			'data-placement': params.placement,
			'data-prompt': params.policyHash,
			'data-state': 'open',
			'data-testid': 'consent-banner-root',
			'data-variant': 'choice',
			dir: textDirOf(params.lang),
			lang: params.lang,
		},
		scrim,
		el(
			'div',
			{
				...shellAttrs,
				class: joinClasses(classes.surface.shell, containerClasses.shell),
				'data-testid': 'consent-banner-shell',
			},
			params.brandingTag,
			el(
				'section',
				{
					...cardAttrs,
					class: joinClasses(classes.surface.card, containerClasses.card),
					'data-testid': 'consent-banner-card',
					tabindex: '-1',
				},
				...params.bodyChildren
			)
		)
	);
};

/**
 * Mount the lightweight first-layer choice banner into `document.body`.
 *
 * @internal
 */
export const mountThinBanner = function mountThinBanner(
	options: ThinBannerOptions
): ThinBannerHandle {
	const { container, init } = options;
	const type = resolveThinContainerType(init);
	const resolved = resolvePlacement(type, init);
	const showClose = init.policy?.presentation?.close === true;
	const barCollapsed = type === 'banner' || type === 'pill';
	const slots = readWordingSlots(init);
	const lang = init.wording?.language ?? init.wording?.default ?? 'en';
	const uiOpts = options.ui ?? {};

	const ui = createUIRoot(
		document.body,
		{
			colorScheme: uiOpts.colorScheme,
			shadow: uiOpts.shadow,
			useShadowDom: uiOpts.useShadowDom,
		},
		`${container.css}\n${baseCss}`,
		options.nonce
	);

	const title = el(
		'h2',
		{
			class: barCollapsed
				? classes.surface.visuallyHidden
				: classes.surface.title,
			'data-testid': 'consent-banner-title',
			id: 'inth-sess-b-title',
		},
		slots.get('firstLayer.title') ?? 'Your privacy choices'
	);
	const bodyText =
		slots.get('firstLayer.body') ??
		'This site uses cookies to improve your browsing experience.';
	const description = el(
		'p',
		{
			class: barCollapsed
				? container.classes.text
				: classes.surface.description,
			'data-testid': 'consent-banner-description',
			id: 'inth-sess-b-description',
		},
		bodyText,
		...buildLegalLinks(init, slots, options.legalLinks, barCollapsed)
	);
	const bodyChildren = buildBodyChildren({
		barCollapsed,
		closeBtn:
			showClose && options.onClose
				? buildCloseButton(slots, options.onClose)
				: null,
		containerClasses: container.classes,
		description,
		footerChildren: buildFooterChildren(options, slots, container.classes),
		title,
	});

	ui.themeRoot.append(
		buildBannerRoot({
			blocking: resolved.blocking,
			bodyChildren,
			brandingTag: buildBrandingTag(init, lang, container.classes),
			containerClasses: container.classes,
			described: bodyText.trim() !== '',
			desktopPlacement: resolved.desktopPlacement,
			edgeStyle: resolved.edgeStyle,
			lang,
			placement: resolved.placement,
			policyHash: init.policy?.hash,
			showClose,
		})
	);

	let destroyed = false;
	return {
		destroy() {
			if (destroyed) {
				return;
			}
			destroyed = true;
			ui.release();
			ui.host.remove();
		},
		host: ui.host,
	};
};
