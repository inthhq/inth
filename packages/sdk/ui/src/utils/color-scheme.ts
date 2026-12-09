/**
 * The `inth-dark` class, kept in its own module so a page that only sets
 * the color scheme does not load the dialog's focus-trap and scroll-lock
 * helpers.
 */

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

/** Options controlling page colour-scheme detection. */
export interface PageColorSchemeOptions {
	/**
	 * Treat `inth-dark` on `<html>` or `<body>` as an explicit dark signal.
	 * Enable when mirroring page state into a shadow root (`inth.js`), and
	 * leave off when the caller itself toggles `inth-dark` on `<html>`.
	 */
	includeInthDarkClass?: boolean;
}

const readExplicitScheme = function readExplicitScheme(
	element: Element | null,
	includeInthDarkClass: boolean
): 'dark' | 'light' | null {
	if (!element) {
		return null;
	}
	if (
		element.classList.contains('dark') ||
		(includeInthDarkClass && element.classList.contains('inth-dark'))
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

/**
 * Resolves whether the current page is rendering in dark mode by checking
 * explicit theme classes/attributes, computed CSS `color-scheme`, and painted
 * background luminance on `<body>` / `<html>`. Defaults to light on an
 * unstyled canvas unless the page opts into dual `light dark` mode.
 */
export const resolvePageDarkMode = function resolvePageDarkMode(
	systemDark: boolean,
	options: PageColorSchemeOptions = {}
): boolean {
	const includeInthDark = options.includeInthDarkClass ?? false;
	const { body, documentElement: html } = document;

	const explicit =
		readExplicitScheme(html, includeInthDark) ??
		readExplicitScheme(body, includeInthDark);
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
 * Watches the page's colour scheme and invokes `onChange` immediately and
 * whenever theme classes/attributes, inline styles, or OS `prefers-color-scheme`
 * change.
 *
 * @returns Cleanup function stopping observers and listeners.
 */
export const watchPageColorScheme = function watchPageColorScheme(
	onChange: (dark: boolean) => void,
	options: PageColorSchemeOptions = {}
): () => void {
	const { body, documentElement: html } = document;
	const query =
		typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)')
			: null;
	const follow = function follow(): void {
		onChange(resolvePageDarkMode(Boolean(query?.matches), options));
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
};

/** A scheme that can take over the class and let go of it again. */
interface ColorScheme {
	apply: () => void;
	stop: () => void;
}

/**
 * Every live scheme, oldest first. Only the newest acts on `<html>`, so two
 * providers never fight over the class; when it goes, the one before it
 * takes over, and the last one takes the class off.
 */
const schemes: ColorScheme[] = [];

/**
 * Manages color scheme preferences.
 *
 * Where `matchMedia` is missing, as in jsdom and a few embedded webviews,
 * `'system'` is light.
 *
 * @param colorScheme - `'light' | 'dark' | 'system'`. Unset follows the page's
 * colour scheme (`dark`/`light` classes, `data-theme`/`data-color-scheme`
 * attributes, CSS `color-scheme`, and painted background luminance) into
 * `inth-dark` on `<html>`. `null` leaves the class to the site and does
 * nothing, as does a call on the server.
 * @returns Cleanup function
 */
export const setupColorScheme = function setupColorScheme(
	colorScheme?: 'light' | 'dark' | 'system' | null
): () => void {
	if (colorScheme === null || typeof document === 'undefined') {
		return () => undefined;
	}
	const root = document.documentElement;
	const systemDarkQuery =
		typeof window.matchMedia === 'function'
			? window.matchMedia('(prefers-color-scheme: dark)')
			: undefined;

	const setInthDark = (dark: boolean) => {
		// Guard against redundant class mutations so MutationObserver does not
		// re-enter after our own toggle.
		if (root.classList.contains('inth-dark') !== dark) {
			root.classList.toggle('inth-dark', dark);
		}
	};

	const updateSystemColorScheme = (e: { matches: boolean }) => {
		setInthDark(e.matches);
	};

	let stopPageWatcher: (() => void) | null = null;

	const scheme: ColorScheme = {
		apply() {
			switch (colorScheme) {
				case 'light': {
					setInthDark(false);
					break;
				}
				case 'dark': {
					setInthDark(true);
					break;
				}
				case 'system': {
					updateSystemColorScheme(systemDarkQuery ?? { matches: false });
					systemDarkQuery?.addEventListener('change', updateSystemColorScheme);
					break;
				}
				default: {
					stopPageWatcher?.();
					stopPageWatcher = watchPageColorScheme(setInthDark, {
						includeInthDarkClass: false,
					});
					break;
				}
			}
		},
		stop() {
			systemDarkQuery?.removeEventListener('change', updateSystemColorScheme);
			stopPageWatcher?.();
			stopPageWatcher = null;
		},
	};

	schemes.at(-1)?.stop();
	schemes.push(scheme);
	scheme.apply();

	let released = false;
	return () => {
		if (released) {
			return;
		}
		released = true;
		const newest = schemes.at(-1) === scheme;
		schemes.splice(schemes.indexOf(scheme), 1);
		if (!newest) {
			return;
		}
		scheme.stop();
		const previous = schemes.at(-1);
		if (previous) {
			previous.apply();
		} else {
			setInthDark(false);
		}
	};
};

/**
 * Inline script that sets `inth-dark` before the first paint, for a server
 * to render in `<head>` ahead of the stylesheet. It runs unbundled, so a
 * module script's deferral cannot lose the race against the first paint.
 *
 * Only `'dark'` and `'system'` need one. Light is the absence of the class,
 * and any other value leaves the class to the site.
 *
 * @param colorScheme - The provider's color scheme.
 * @returns Script source, or an empty string when none is needed.
 */
export const buildColorSchemeScript = function buildColorSchemeScript(
	colorScheme: string | null | undefined
): string {
	if (colorScheme === 'dark') {
		return "document.documentElement.classList.add('inth-dark');";
	}
	if (colorScheme === 'system') {
		// `matchMedia` is missing in some embedded webviews, and a throw here
		// would stop the rest of the document from parsing.
		return "try{document.documentElement.classList.toggle('inth-dark',matchMedia('(prefers-color-scheme:dark)').matches)}catch(e){}";
	}
	return '';
};
