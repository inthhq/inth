/**
 * The element the stock UI renders into: a `[data-inth-ui]` host, by
 * default with a shadow root holding the stylesheet, a `.inth-host`
 * wrapper and the `.inth-theme-root` the surfaces append to.
 *
 * Shared by `mountConsentUI` and the init script's banner, so the engine
 * can take over the root the init script mounted.
 */
import { PAGE_DIR_ATTRIBUTE } from '@inth/sdk-ui/utils/page-direction';

import type { ConsentUIOptions } from '../consent-client.model';
import { h } from './h';

const HOST_ATTRIBUTE = 'data-inth-ui';

/** A mounted UI root. */
export interface UIRoot {
	host: HTMLElement;
	root: ShadowRoot | HTMLElement;
	wrapper: HTMLElement;
	themeRoot: HTMLElement;
	/** The stock `<style>`, when there is one. */
	style: HTMLStyleElement | null;
	/** Stops following the colour scheme and the page's direction. */
	release: () => void;
}

/**
 * Shadow content is not a child, so the host matches `:empty`, and themes
 * such as Shopify's Dawn hide `div:empty`. Page rules beat `:host`, so only
 * an inline `!important` keeps the host displayed.
 */
const attachShadowRoot = function attachShadowRoot(
	host: HTMLElement
): ShadowRoot {
	host.style.setProperty('display', 'block', 'important');
	return host.attachShadow({ mode: 'open' });
};

/**
 * A `<style>` carrying the client's nonce: a nonce-based `style-src`
 * blocks an unnonced one, even in a shadow root.
 */
export const createStyle = function createStyle(
	text: string,
	nonce: string | undefined
): HTMLStyleElement {
	const style = h('style', {}, text);
	if (nonce) {
		style.nonce = nonce;
	}
	return style;
};

const PAGE_THEME_ATTRIBUTES = [
	'data-theme',
	'data-color-scheme',
	'data-bs-theme',
	'data-mode',
] as const;

const PAGE_OBSERVED_ATTRIBUTES = ['class', 'style', ...PAGE_THEME_ATTRIBUTES];

interface RGBA {
	r: number;
	g: number;
	b: number;
	a: number;
}

const readExplicitScheme = function readExplicitScheme(
	element: Element | null
): 'dark' | 'light' | null {
	if (!element) {
		return null;
	}
	if (
		element.classList.contains('inth-dark') ||
		element.classList.contains('dark')
	) {
		return 'dark';
	}
	if (element.classList.contains('light')) {
		return 'light';
	}
	for (const attr of PAGE_THEME_ATTRIBUTES) {
		const raw = element.getAttribute(attr)?.trim().toLowerCase();
		if (raw === 'dark' || raw === 'light') {
			return raw;
		}
	}
	return null;
};

const readCssColorScheme = function readCssColorScheme(
	element: HTMLElement | null
): 'dark' | 'light' | 'dual' | null {
	if (!element) {
		return null;
	}
	const raw =
		(typeof getComputedStyle === 'function'
			? getComputedStyle(element).colorScheme
			: '') ||
		element.style.colorScheme ||
		'';
	const tokens = raw.toLowerCase().split(/\s+/u).filter(Boolean);
	const hasDark = tokens.includes('dark');
	const hasLight = tokens.includes('light');
	if (hasDark && hasLight) {
		return 'dual';
	}
	if (hasDark) {
		return 'dark';
	}
	if (hasLight) {
		return 'light';
	}
	return null;
};

const parseAlpha = function parseAlpha(raw: string | undefined): number {
	if (!raw) {
		return 1;
	}
	const trimmed = raw.trim();
	const parsed = Number.parseFloat(trimmed);
	if (!Number.isFinite(parsed)) {
		return 1;
	}
	const normalized = trimmed.endsWith('%') ? parsed / 100 : parsed;
	return Math.min(1, Math.max(0, normalized));
};

const parseRgbChannel = function parseRgbChannel(
	raw: string,
	unitScale: number
): number | null {
	const trimmed = raw.trim();
	const parsed = Number.parseFloat(trimmed);
	if (!Number.isFinite(parsed)) {
		return null;
	}
	const normalized = trimmed.endsWith('%') ? parsed / 100 : parsed / unitScale;
	return Math.min(1, Math.max(0, normalized));
};

const parseRgbTuple = function parseRgbTuple(
	parts: readonly string[],
	unitScale: number,
	alphaRaw: string | undefined
): RGBA | null {
	if (parts.length < 3) {
		return null;
	}
	const r = parseRgbChannel(parts[0] ?? '', unitScale);
	const g = parseRgbChannel(parts[1] ?? '', unitScale);
	const b = parseRgbChannel(parts[2] ?? '', unitScale);
	if (r === null || g === null || b === null) {
		return null;
	}
	return { a: parseAlpha(alphaRaw), b, g, r };
};

const parseCssColor = function parseCssColor(value: string): RGBA | null {
	const trimmed = value.trim().toLowerCase();
	if (!trimmed || trimmed === 'transparent') {
		return null;
	}
	const rgbMatch = /^rgba?\((?<channels>.+)\)$/u.exec(trimmed);
	if (rgbMatch) {
		const [colorPart = '', slashAlpha] = (
			rgbMatch.groups?.channels ?? ''
		).split('/');
		const parts = colorPart.includes(',')
			? colorPart.split(',')
			: colorPart.trim().split(/\s+/u);
		return parseRgbTuple(parts, 255, slashAlpha ?? parts[3]);
	}
	const srgbMatch = /^color\(srgb\s+(?<channels>.+)\)$/u.exec(trimmed);
	if (srgbMatch) {
		const [colorPart = '', slashAlpha] = (
			srgbMatch.groups?.channels ?? ''
		).split('/');
		return parseRgbTuple(colorPart.trim().split(/\s+/u), 1, slashAlpha);
	}
	return null;
};

const readBackgroundColor = function readBackgroundColor(
	element: HTMLElement | null
): RGBA | null {
	if (!element) {
		return null;
	}
	const raw =
		(typeof getComputedStyle === 'function'
			? getComputedStyle(element).backgroundColor
			: '') ||
		element.style.backgroundColor ||
		'';
	const parsed = parseCssColor(raw);
	return parsed && parsed.a > 0 ? parsed : null;
};

const compositeOver = function compositeOver(fg: RGBA, bg: RGBA): RGBA {
	const inv = 1 - fg.a;
	const a = fg.a + bg.a * inv;
	if (a <= 0) {
		return { a: 0, b: 0, g: 0, r: 0 };
	}
	return {
		a,
		b: (fg.b * fg.a + bg.b * bg.a * inv) / a,
		g: (fg.g * fg.a + bg.g * bg.a * inv) / a,
		r: (fg.r * fg.a + bg.r * bg.a * inv) / a,
	};
};

const linearizeChannel = function linearizeChannel(channel: number): number {
	return channel <= 0.03928
		? channel / 12.92
		: ((channel + 0.055) / 1.055) ** 2.4;
};

const isDarkColor = function isDarkColor(color: RGBA): boolean {
	const luminance =
		0.2126 * linearizeChannel(color.r) +
		0.7152 * linearizeChannel(color.g) +
		0.0722 * linearizeChannel(color.b);
	// WCAG relative-luminance contrast midpoint between white and black.
	return luminance < 0.179;
};

const resolvePageDarkMode = function resolvePageDarkMode(
	systemDark: boolean
): boolean {
	const { body, documentElement: html } = document;

	const explicit = readExplicitScheme(html) ?? readExplicitScheme(body);
	if (explicit !== null) {
		return explicit === 'dark';
	}

	const htmlCss = readCssColorScheme(html);
	if (htmlCss === 'dark' || htmlCss === 'light') {
		return htmlCss === 'dark';
	}
	const bodyCss = readCssColorScheme(body);
	if (bodyCss === 'dark' || bodyCss === 'light') {
		return bodyCss === 'dark';
	}
	const dualScheme = htmlCss === 'dual' || bodyCss === 'dual';

	const bodyBg = readBackgroundColor(body);
	const htmlBg = readBackgroundColor(html);
	if (bodyBg || htmlBg) {
		const canvas: RGBA =
			dualScheme && systemDark
				? { a: 1, b: 0, g: 0, r: 0 }
				: { a: 1, b: 1, g: 1, r: 1 };
		const underBody = htmlBg ? compositeOver(htmlBg, canvas) : canvas;
		const effective = bodyBg ? compositeOver(bodyBg, underBody) : underBody;
		return isDarkColor(effective);
	}

	return dualScheme ? systemDark : false;
};

/**
 * Follow the configured colour scheme on the UI wrapper.
 *
 * The stylesheet keys dark tokens off a `.inth-dark` ancestor of
 * `.inth-theme-root`; inside a shadow root nothing on `<html>` reaches
 * it, so the wrapper carries the class itself. When `scheme` is `null`
 * (the default for `createUIRoot`), the UI follows the page's colour
 * scheme via explicit theme classes/attributes, computed CSS
 * `color-scheme`, and painted page background luminance.
 *
 * @param wrapper - The `.inth-host` wrapper.
 * @returns Stops following it.
 */
export const applyColorScheme = function applyColorScheme(
	wrapper: HTMLElement,
	host: HTMLElement,
	scheme: Exclude<ConsentUIOptions['colorScheme'], undefined>
): () => void {
	const set = function set(dark: boolean): void {
		// The wrapper serves `.inth-dark .inth-theme-root`; the host serves the
		// `:host(.inth-dark)` variants the generated sheet adds for `:root`.
		wrapper.classList.toggle('inth-dark', dark);
		host.classList.toggle('inth-dark', dark);
		host.style.colorScheme = dark ? 'dark' : 'light';
	};
	if (scheme === null) {
		const { body, documentElement: html } = document;
		const query =
			typeof window.matchMedia === 'function'
				? window.matchMedia('(prefers-color-scheme: dark)')
				: null;
		const follow = function follow(): void {
			set(resolvePageDarkMode(Boolean(query?.matches)));
		};
		follow();
		const observer = new MutationObserver(follow);
		observer.observe(html, { attributeFilter: PAGE_OBSERVED_ATTRIBUTES });
		if (body) {
			observer.observe(body, { attributeFilter: PAGE_OBSERVED_ATTRIBUTES });
		}
		query?.addEventListener('change', follow);
		return () => {
			observer.disconnect();
			query?.removeEventListener('change', follow);
		};
	}
	if (scheme !== 'system' || typeof window.matchMedia !== 'function') {
		set(scheme === 'dark');
		return () => {
			/* nothing to release */
		};
	}
	const query = window.matchMedia('(prefers-color-scheme: dark)');
	const onChange = function onChange(): void {
		set(query.matches);
	};
	onChange();
	query.addEventListener('change', onChange);
	return () => {
		query.removeEventListener('change', onChange);
	};
};

/**
 * Copy the document's direction, `<html dir>`, onto the UI wrapper, and
 * follow it.
 *
 * The banner's corner, the Drawer's edge and the required links follow
 * `<html dir>` alone, never the container the UI mounts in. The stylesheet
 * reads `:root[dir='rtl']`, which a shadow root cannot see, so the wrapper
 * carries the direction for its twin rules.
 *
 * @param wrapper - The `.inth-host` wrapper.
 * @returns Stops following it.
 */
export const followPageDirection = function followPageDirection(
	wrapper: HTMLElement
): () => void {
	const html = document.documentElement;
	const follow = function follow(): void {
		wrapper.setAttribute(
			PAGE_DIR_ATTRIBUTE,
			html.dir === 'rtl' ? 'rtl' : 'ltr'
		);
	};
	follow();
	const observer = new MutationObserver(follow);
	observer.observe(html, { attributeFilter: ['dir'] });
	return () => {
		observer.disconnect();
	};
};

/**
 * Add the `stylesheetUrls` links to the UI root.
 *
 * A nonce-based `style-src` blocks an unnonced `<link>`, even in a shadow
 * root, so each link carries the client's nonce. Call it after the stock
 * `<style>` is in place, so that sheet's `@layer` order statement comes
 * first: a Tailwind 4 sheet's utilities then outrank the stock components.
 */
export const appendStylesheetLinks = function appendStylesheetLinks(
	root: ShadowRoot | HTMLElement,
	stylesheetUrls: readonly string[] | undefined,
	nonce: string | undefined
): void {
	for (const href of stylesheetUrls ?? []) {
		const link = h('link', { href, rel: 'stylesheet' });
		if (nonce) {
			link.nonce = nonce;
		}
		root.append(link);
	}
};

/**
 * Build the UI root and append it to `container`.
 *
 * @param styleText - The stock sheet; empty for none.
 * @param beforeContent - Called with the root after the `<style>` and
 * before the wrapper, for `stylesheetUrls` links.
 */
export const createUIRoot = function createUIRoot(
	container: HTMLElement,
	options: Pick<ConsentUIOptions, 'colorScheme' | 'shadow' | 'useShadowDom'>,
	styleText: string,
	nonce: string | undefined,
	beforeContent?: (root: ShadowRoot | HTMLElement) => void
): UIRoot {
	const host = h('div', { [HOST_ATTRIBUTE]: '' });
	const useShadow = options.useShadowDom ?? options.shadow ?? true;
	const root: ShadowRoot | HTMLElement = useShadow
		? attachShadowRoot(host)
		: host;
	const style = styleText ? createStyle(styleText, nonce) : null;
	if (style) {
		root.append(style);
	}
	beforeContent?.(root);
	const wrapper = h('div', { class: 'inth-host' });
	const themeRoot = h('div', { class: 'inth-theme-root' });
	wrapper.append(themeRoot);
	const releaseDirection = followPageDirection(wrapper);
	root.append(wrapper);
	container.append(host);
	const releaseScheme = applyColorScheme(
		wrapper,
		host,
		// Follow the page's colour scheme by default so light sites never render
		// a dark banner under OS dark mode; pass `'system'` to follow the OS.
		options.colorScheme === undefined ? null : options.colorScheme
	);
	return {
		host,
		release: () => {
			releaseScheme();
			releaseDirection();
		},
		root,
		style,
		themeRoot,
		wrapper,
	};
};
