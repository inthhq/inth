/**
 * Framework-agnostic build-time HTML renderer for schema-3 static choice
 * banners. Used by `@inth/vue/vite` and `@inth/svelte/vite` so SPA builds
 * inline the exact stock banner markup and minimal first-paint CSS into
 * `index.html` without depending on `react-dom/server`.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	StaticBannerRenderer,
	StaticBannerSheet,
} from '@inth/sdk-core/build';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import type { FirstPaintPayload } from '@inth/sdk-core/session';
import { EARLY_CONSENT_TAP_SCRIPT } from '@inth/sdk-core/surface-actions';
import { baseTranslations } from '@inth/sdk-translations/all';

import {
	generateStaticPolicyAppearanceCSS,
	mergePolicyAppearanceTheme,
	resolveActionAppearance,
} from '../theme';
import type { PolicyAppearance, Theme } from '../theme';
import {
	BRAND_MARKS,
	brandingTagHiddenText,
	OPENS_IN_NEW_TAB,
	resolveBrandingTag,
} from './branding';
import { projectFirstPaint } from './envelope-controller';
import type { FirstPaintInput, SurfaceState } from './envelope-controller';
import { panelClose } from './envelope-primitives';
import type { SurfaceAction } from './envelope-surface';
import { legalLinkNewTabCue } from './legal-links';
import { equalWeight, sessionLegalLinkEntries } from './surface-parts';
import { getTextDirection } from './text-direction';

/** Component class maps required to render the stock static banner. @internal */
export interface StaticBannerClassNames {
	readonly banner: Readonly<Record<string, string>>;
	readonly button: Readonly<Record<string, string>>;
	readonly card: Readonly<Record<string, string>>;
	readonly drawer: Readonly<Record<string, string>>;
	readonly expand: Readonly<Record<string, string>>;
	/** `legal-links.module.css`, for the policy links after the description. */
	readonly legalLinks: Readonly<Record<string, string>>;
	readonly pill: Readonly<Record<string, string>>;
	readonly surface: Readonly<Record<string, string>>;
}

/** Container stylesheets passed into {@link createStaticBannerRenderer}. @internal */
export interface StaticBannerSheetSet {
	readonly tokens: StaticBannerSheet;
	readonly button: StaticBannerSheet;
	readonly surface: StaticBannerSheet;
	readonly card: StaticBannerSheet;
	readonly banner: StaticBannerSheet;
	readonly drawer: StaticBannerSheet;
	readonly pill: StaticBannerSheet;
	/** The `parts` sheet, which holds the legal-link rules. */
	readonly parts: StaticBannerSheet;
}

const escapeHtml = (value: string): string =>
	value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');

const attrs = (
	entries: Readonly<Record<string, string | boolean | undefined>>
): string => {
	const parts: string[] = [];
	for (const [key, value] of Object.entries(entries)) {
		if (value === undefined || value === false) {
			continue;
		}
		parts.push(value === true ? key : `${key}="${escapeHtml(value)}"`);
	}
	return parts.length > 0 ? ` ${parts.join(' ')}` : '';
};

const cx = (...names: (string | undefined)[]): string | undefined =>
	names.filter(Boolean).join(' ') || undefined;

const langAttrs = (
	lang: string | undefined,
	surfaceLanguage: string
): Record<string, string | undefined> =>
	lang && lang !== surfaceLanguage ? { dir: getTextDirection(lang), lang } : {};

const CLOSE_SVG =
	'<svg aria-hidden="true" fill="none" height="16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" width="16"><path d="M18 6 6 18M6 6l12 12"></path></svg>';

const ACTION_TEST_IDS: Record<SurfaceAction, string> = {
	accept: 'consent-banner-accept-button',
	customize: 'consent-banner-customize-button',
	dismiss: 'consent-banner-dismiss-button',
	reject: 'consent-banner-reject-button',
	save: 'consent-banner-save-button',
};

const SECURED_BY_BUNDLES: Readonly<
	Record<
		string,
		{
			readonly common?: {
				readonly opensInNewTab?: string;
				readonly securedBy?: string;
			};
		}
	>
> = baseTranslations;

/**
 * "Consent by" in the banner's language: the exact tag, then its primary
 * subtag (`de-AT` reads `de`), then English. Like the live tag, the words
 * take their language's direction when translated, and `ltr` in English.
 */
const securedByFor = (
	language: string
): {
	readonly dir: 'ltr' | 'rtl';
	readonly opensInNewTab: string;
	readonly text: string;
} => {
	const lower = language.toLowerCase();
	const key = [lower, lower.split('-')[0] ?? ''].find((tag) =>
		Object.hasOwn(SECURED_BY_BUNDLES, tag)
	);
	const common = key ? SECURED_BY_BUNDLES[key]?.common : undefined;
	const text = common?.securedBy;
	const opensInNewTab = common?.opensInNewTab ?? OPENS_IN_NEW_TAB;
	return text
		? { dir: getTextDirection(key), opensInNewTab, text }
		: { dir: 'ltr', opensInNewTab, text: 'Consent by' };
};

const renderBrandTag = (
	branding: FirstPaintPayload['branding'],
	language: string,
	classNames: StaticBannerClassNames,
	presentation: Readonly<Record<string, string>>
): string => {
	const tag = resolveBrandingTag({ branding: branding ?? 'inth' });
	if (!tag) {
		return '';
	}
	const securedBy = securedByFor(language);
	const glyph = BRAND_MARKS[tag.brand];
	const paths = glyph.paths
		.map((path) =>
			path.evenOdd
				? `<path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="${path.d}"></path>`
				: `<path fill="currentColor" d="${path.d}"></path>`
		)
		.join('');
	const svg = `<svg${attrs({
		'aria-hidden': 'true',
		class: classNames.surface.tagMark,
		fill: 'none',
		viewBox: glyph.viewBox,
		xmlns: 'http://www.w3.org/2000/svg',
	})}>${paths}</svg>`;
	return `<a${attrs({
		class: cx(classNames.surface.tag, presentation.tag),
		dir: securedBy.dir,
		href: tag.href,
		rel: 'noreferrer',
		target: '_blank',
	})}><span>${escapeHtml(securedBy.text)}</span>${svg}<span${attrs({
		class: classNames.surface.visuallyHidden,
	})}>${escapeHtml(brandingTagHiddenText(tag.brand, securedBy.opensInNewTab))}</span></a>`;
};

/** The links the live banner shows by default: both on a Card or Drawer, the privacy policy alone on a Banner or Pill. */
const CARD_LEGAL_LINKS = ['privacyPolicy', 'cookiePolicy'] as const;
const BAR_LEGAL_LINKS = ['privacyPolicy'] as const;

/**
 * The policy links after the description, as the live banner renders them
 * by default: labelled from the pack (`link.*`) at the URLs `/init` gives.
 * Links an app passes only in its runtime code (the `legalLinks` option)
 * are not known at build time; they appear once the app mounts.
 */
const renderLegalLinksHtml = (
	state: SurfaceState,
	classNames: StaticBannerClassNames,
	barCollapsed: boolean,
	sessionLinks: Readonly<Record<string, string>> | undefined
): string => {
	const entries = sessionLegalLinkEntries(
		undefined,
		barCollapsed ? BAR_LEGAL_LINKS : CARD_LEGAL_LINKS,
		state.text,
		sessionLinks
	);
	if (entries.length === 0) {
		return '';
	}
	const { opensInNewTab } = securedByFor(state.text.language);
	const links = entries
		.map((entry) => {
			// A new-tab link keeps its comma out of its name and says it
			// opens a new tab to screen readers.
			let comma = '';
			if (entry.separated) {
				comma = entry.opensInNewTab ? '<span aria-hidden="true">,</span>' : ',';
			}
			const cue = entry.opensInNewTab
				? `<span${attrs({ class: classNames.surface.visuallyHidden })}>${escapeHtml(
						legalLinkNewTabCue(entry, opensInNewTab)
					)}</span>`
				: '';
			const tail = `${comma}${cue}`;
			return `<span><a${attrs({
				class: classNames.legalLinks.legalLink,
				'data-testid': `consent-banner-legal-link-${entry.key}`,
				href: entry.href,
				rel: entry.rel,
				target: entry.target,
			})}>${escapeHtml(entry.label)}${tail}</a>${entry.separated ? ' ' : ''}</span>`;
		})
		.join('');
	return `<span> ${links}</span>`;
};

const renderFooterGroupsHtml = (
	state: SurfaceState,
	classNames: StaticBannerClassNames,
	presentation: Readonly<Record<string, string>>,
	panelId: string,
	inBar: boolean,
	theme: Theme | undefined
): string => {
	const shown = state.banner;
	if (!shown) {
		return '';
	}
	const { footer } = shown;
	const { button, surface } = classNames;
	const equal = equalWeight(footer, theme);
	const surfaceLang = state.text.language;

	const renderButton = (action: SurfaceAction): string | null => {
		if (action === 'save') {
			return null;
		}
		const controlId = footer.controls[action];
		const control = controlId
			? shown.view.envelope.controls.find((c) => c.id === controlId)
			: undefined;
		const label = control ? state.text.labelOf(control) : null;
		const text = label?.text ?? state.labels[action] ?? '';
		const look = {
			...resolveActionAppearance(
				theme,
				action,
				footer.primaryActions.includes(action)
			),
			...equal.shared(action),
		};
		const isCustomize = action === 'customize';
		const inner =
			label && label.lang !== surfaceLang
				? `<span${attrs(langAttrs(label.lang, surfaceLang))}>${escapeHtml(text)}</span>`
				: escapeHtml(text);
		return `<button${attrs({
			'aria-controls': isCustomize && !inBar ? panelId : undefined,
			'aria-expanded': isCustomize ? 'false' : undefined,
			class: button.button,
			'data-action': action,
			'data-inth-control': controlId,
			'data-mode': look.mode,
			'data-size': 'small',
			'data-testid': ACTION_TEST_IDS[action],
			'data-variant': look.variant,
			type: 'button',
		})}>${inner}</button>`;
	};

	return footer.actionGroups
		.map((group) => {
			const buttons = group
				.map(renderButton)
				.filter((item): item is string => item !== null);
			if (buttons.length === 0) {
				return '';
			}
			if (buttons.length === 1) {
				return buttons[0] ?? '';
			}
			return `<div${attrs({
				class: cx(
					surface.actionGroup,
					presentation.actionGroup,
					equal.groupClass(group)
				),
				'data-testid': 'consent-banner-footer-sub-group',
			})}>${buttons.join('')}</div>`;
		})
		.join('');
};

/** The first layer's body text, as the description `<p>` shows it. */
const staticBodyText = (state: SurfaceState): string =>
	state.banner?.body?.text ?? state.description ?? '';

/**
 * A blocking dialog reads its body as its description when it opens; an
 * empty body leaves the dialog with its name alone.
 */
const describedByFor = (
	state: SurfaceState,
	blocking: boolean,
	descriptionId: string
): string | undefined =>
	blocking && staticBodyText(state).trim() !== '' ? descriptionId : undefined;

const renderCardBodyHtml = (input: {
	barCollapsed: boolean;
	classNames: StaticBannerClassNames;
	closeButtonHtml: string;
	descriptionId: string;
	legalLinksHtml: string;
	panelId: string;
	presentation: Readonly<Record<string, string>>;
	state: SurfaceState;
	theme: Theme | undefined;
	titleId: string;
}): string => {
	const {
		barCollapsed,
		classNames,
		closeButtonHtml,
		descriptionId,
		legalLinksHtml,
		panelId,
		presentation,
		state,
		theme,
		titleId,
	} = input;
	const shown = state.banner;
	const { expand, surface } = classNames;
	const surfaceLang = state.text.language;
	const titleText = shown?.title?.text ?? state.title ?? '';
	const bodyText = staticBodyText(state);
	const titleLang = shown?.title?.lang;
	const bodyLang = shown?.body?.lang;
	const carrier = shown?.body ? 'firstLayer' : undefined;
	const statusHtml = `<output${attrs({
		'aria-atomic': 'true',
		'aria-live': 'polite',
		class: surface.visuallyHidden,
		'data-testid': 'consent-banner-status',
	})}></output>`;
	const footerHtml = renderFooterGroupsHtml(
		state,
		classNames,
		presentation,
		panelId,
		barCollapsed,
		theme
	);

	if (barCollapsed) {
		return `<h2${attrs({
			class: surface.visuallyHidden,
			'data-testid': 'consent-banner-title',
			id: titleId,
			...langAttrs(titleLang, surfaceLang),
		})}>${escapeHtml(titleText)}</h2><div${attrs({ class: presentation.row })}><p${attrs(
			{
				class: presentation.text,
				'data-inth-carrier': carrier,
				'data-testid': 'consent-banner-description',
				id: descriptionId,
				...langAttrs(bodyLang, surfaceLang),
			}
		)}>${escapeHtml(bodyText)}${legalLinksHtml}</p><div${attrs({
			class: presentation.actions,
			'data-testid': 'consent-banner-footer',
		})}>${footerHtml}</div>${closeButtonHtml}</div>${statusHtml}`;
	}

	return `<div${attrs({
		class: cx(surface.head, presentation.head),
		'data-testid': 'consent-banner-header',
	})}><h2${attrs({
		class: surface.title,
		'data-testid': 'consent-banner-title',
		id: titleId,
		...langAttrs(titleLang, surfaceLang),
	})}>${escapeHtml(titleText)}</h2><p${attrs({
		class: surface.description,
		'data-inth-carrier': carrier,
		'data-testid': 'consent-banner-description',
		id: descriptionId,
		...langAttrs(bodyLang, surfaceLang),
	})}>${escapeHtml(bodyText)}${legalLinksHtml}</p>${closeButtonHtml}</div><div${attrs(
		{
			class: expand.panel,
			'data-open': 'false',
			'data-testid': 'consent-banner-expand-panel',
			id: panelId,
			inert: true,
		}
	)}><div${attrs({ class: expand.inner })}><div${attrs({
		class: expand.scroll,
		'data-testid': 'consent-banner-body',
		tabindex: '-1',
	})}></div></div></div>${statusHtml}<div${attrs({
		class: cx(surface.footer, presentation.footer),
		'data-testid': 'consent-banner-footer',
	})}>${footerHtml}</div>`;
};

/**
 * The policy's button looks and its colours, radius and footer rules, as
 * the app's banner draws them.
 *
 * A site's own `theme`, such as `theme.consentActions`, lives only in its
 * app code, which the build does not run. It applies once the app mounts,
 * as it does over any server-rendered banner.
 *
 * The style goes inside the static banner, so it leaves with it whenever
 * the banner is removed: no matching policy, a stored choice, or the app's
 * banner taking over. It has no `id`: the app syncs its own
 * `inth-policy-appearance` element in `<head>`, which outweighs this one
 * while both are in the page.
 */
const staticPolicyAppearance = (
	surface: NonNullable<FirstPaintPayload['surface']>
): { styleHtml: string; theme: Theme | undefined } => {
	const appearance = surface.view?.policy?.appearance as
		| PolicyAppearance
		| undefined;
	const css = generateStaticPolicyAppearanceCSS(appearance);
	return {
		styleHtml: css ? `<style>${css}</style>` : '',
		theme: mergePolicyAppearanceTheme(undefined, appearance),
	};
};

/**
 * Renders the stock choice banner HTML (including `EARLY_CONSENT_TAP_SCRIPT`)
 * from a schema-3 `FirstPaintPayload`, or `undefined` when the payload shows
 * no choice banner or uses `all-in-one` flow.
 *
 * @internal
 */
export const renderStaticBannerHtmlFromFirstPaint =
	function renderStaticBannerHtmlFromFirstPaint(
		paint: FirstPaintPayload | undefined,
		classNames: StaticBannerClassNames
	): string | undefined {
		if (!paint || paint.firstLayer !== 'choice' || !paint.surface) {
			return undefined;
		}
		const state = projectFirstPaint(
			paint.surface as unknown as FirstPaintInput
		);
		const shown = state.banner;
		const { layout } = state;
		if (!shown || !layout) {
			return undefined;
		}
		const { desktop } = layout;
		if (desktop.flow === 'all-in-one') {
			return undefined;
		}

		const presentation = classNames[desktop.type] ?? classNames.card;
		const { styleHtml, theme } = staticPolicyAppearance(paint.surface);
		const { surface } = classNames;
		const barCollapsed = desktop.type === 'banner' || desktop.type === 'pill';
		const close = panelClose(state);
		const titleId = 'inth-banner-static-title';
		const descriptionId = 'inth-banner-static-description';
		const panelId = 'inth-banner-static-panel';
		const closeButtonHtml = close
			? `<button${attrs({
					'aria-label': close.label.text,
					class: surface.close,
					'data-action': 'close',
					'data-inth-control': close.control.id,
					'data-testid': 'consent-banner-close',
					dir: close.label.dir,
					lang: close.label.lang,
					type: 'button',
				})}>${CLOSE_SVG}</button>`
			: '';

		const cardBodyHtml = renderCardBodyHtml({
			barCollapsed,
			classNames,
			closeButtonHtml,
			descriptionId,
			legalLinksHtml: renderLegalLinksHtml(
				state,
				classNames,
				barCollapsed,
				paint.surface.view?.legalLinks
			),
			panelId,
			presentation,
			state,
			theme,
			titleId,
		});
		const overlayHtml = desktop.blocking
			? `<div${attrs({
					'aria-hidden': 'true',
					class: surface.scrim,
					'data-testid': 'consent-banner-overlay',
				})}></div>`
			: '';
		const tagHtml = renderBrandTag(
			paint.branding,
			state.text.language,
			classNames,
			presentation
		);
		const rootHtml = `<div${attrs({
			[SURFACE_ROOT_ATTRIBUTE]: 'banner',
			class: cx(surface.root, presentation.root),
			'data-blocking': desktop.blocking ? 'true' : undefined,
			'data-close': close ? 'true' : undefined,
			'data-container': desktop.placement,
			'data-edge-style': desktop.edgeStyle,
			'data-entry': 'immediate',
			'data-flow': desktop.flow,
			'data-placement': desktop.placement,
			'data-prompt': shown.view.envelope.hash,
			'data-state': 'open',
			'data-testid': 'consent-banner-root',
			'data-variant': 'choice',
			dir: state.text.dir,
			lang: state.text.language,
		})}>${overlayHtml}<div${attrs({
			'aria-describedby': describedByFor(
				state,
				desktop.blocking,
				descriptionId
			),
			'aria-labelledby': desktop.blocking ? titleId : undefined,
			'aria-modal': desktop.blocking ? 'true' : undefined,
			class: cx(surface.shell, presentation.shell),
			'data-testid': 'consent-banner-shell',
			role: desktop.blocking ? 'dialog' : undefined,
		})}>${tagHtml}<section${attrs({
			'aria-labelledby': desktop.blocking ? undefined : titleId,
			class: cx(surface.card, presentation.card),
			'data-testid': 'consent-banner-card',
			role: desktop.blocking ? undefined : 'region',
			tabindex: '-1',
		})}>${cardBodyHtml}</section></div></div>`;

		return `<script>${EARLY_CONSENT_TAP_SCRIPT}</script>${styleHtml}${rootHtml}`;
	};

const uniqueSheets = (
	sheets: readonly StaticBannerSheet[]
): readonly StaticBannerSheet[] => [
	...new Map(
		sheets.map((sheet) => [sheet.id, { css: sheet.css, id: sheet.id }])
	).values(),
];

/**
 * Builds a {@link StaticBannerRenderer} for `@inth/vue/vite` and
 * `@inth/svelte/vite` from the shared `@inth/sdk/ui` class maps and sheets.
 *
 * @internal
 */
export const createStaticBannerRenderer =
	function createStaticBannerRenderer(input: {
		classNames: StaticBannerClassNames;
		sheets: StaticBannerSheetSet;
	}): StaticBannerRenderer {
		const { classNames, sheets } = input;
		// In `styles.css` order: the legal-link rules in `parts` come before
		// the surface's.
		const shared = [sheets.tokens, sheets.button, sheets.parts, sheets.surface];
		const containerSheets: Record<string, readonly StaticBannerSheet[]> = {
			banner: uniqueSheets([...shared, sheets.banner]),
			card: uniqueSheets([...shared, sheets.card]),
			drawer: uniqueSheets([...shared, sheets.drawer]),
			pill: uniqueSheets([...shared, sheets.pill]),
		};
		const allSheets = uniqueSheets([
			...shared,
			sheets.card,
			sheets.banner,
			sheets.pill,
			sheets.drawer,
		]);
		return {
			STATIC_BANNER_SHEETS: allSheets,
			renderStaticBanner: (init) =>
				'firstLayer' in init
					? renderStaticBannerHtmlFromFirstPaint(init, classNames)
					: undefined,
			staticBannerSheets: (markup) => {
				const placement = markup?.split('data-placement="')[1] ?? '';
				const type = placement.slice(0, placement.search(/[-"]/u));
				return (type && containerSheets[type]) || allSheets;
			},
		};
	};
