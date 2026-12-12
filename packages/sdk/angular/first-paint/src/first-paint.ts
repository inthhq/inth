/// <reference types="node" />
/**
 * The post-build step that gives a client-rendered Angular CLI app the
 * first paint `@inth/solid/vite` and `@inth/react` builds get: the early
 * `/v1/consent/init` script and the stock choice banner, hidden, in
 * `index.html`.
 *
 * The Angular CLI's application builder runs esbuild, not Vite, so the
 * shared `createConsentManifestPlugin()` cannot run inside the build. This
 * module runs that plugin's `index.html` transform over the page the build
 * wrote instead. It runs in Node, so it imports nothing from
 * `@angular/core` and no component.
 *
 * @packageDocumentation
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { createConsentManifestPlugin, readBuildEnv } from '@inth/sdk/build';
import type {
	InitPrefetchOptions,
	StaticBannerRenderer,
	StaticBannerSheet,
} from '@inth/sdk/build';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import bannerStyles from '@inth/sdk/ui/styles/components/consent-banner';
import cardStyles from '@inth/sdk/ui/styles/components/consent-card';
import drawerStyles from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import pillStyles from '@inth/sdk/ui/styles/components/consent-pill';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import legalLinkStyles from '@inth/sdk/ui/styles/components/legal-links';
import * as bannerSheet from '@inth/sdk/ui/styles/sheets/banner';
import * as buttonSheet from '@inth/sdk/ui/styles/sheets/button';
import * as cardSheet from '@inth/sdk/ui/styles/sheets/card';
import * as drawerSheet from '@inth/sdk/ui/styles/sheets/drawer';
import * as partsSheet from '@inth/sdk/ui/styles/sheets/parts';
import * as pillSheet from '@inth/sdk/ui/styles/sheets/pill';
import * as surfaceSheet from '@inth/sdk/ui/styles/sheets/surface';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import { createStaticBannerRenderer } from '@inth/sdk/ui/utils/static-banner';

export type { InitPrefetchOptions } from '@inth/sdk/build';

const LABEL = '@inth/angular/first-paint';

/** The variable the project URL is read from, as `createConsentRoute()` does. */
export const FIRST_PAINT_PROJECT_URL_ENV = 'INTH_PROJECT_URL';

/** What marks a page that already has the early `/v1/consent/init` script. */
const PREFETCH_MARKER = 'id="inth-initial-data-prefetch"';
/** What marks a page that already has the static banner. */
const STATIC_BANNER_MARKER = 'data-inth-static-banner';

/** Where messages go. Each one starts with `@inth/angular/first-paint:`. */
export interface FirstPaintLogger {
	info: (message: string) => void;
	warn: (message: string) => void;
}

/** Options accepted by {@link transformFirstPaintHtml}. */
export interface FirstPaintOptions {
	/**
	 * Your Inth project URL, the one `provideInth({ projectUrl })` gets. It
	 * must be absolute: a relative URL such as an SSR consent route has no
	 * manifest to read at build time. Defaults to `INTH_PROJECT_URL` from
	 * the environment or a `.env` file in `root`.
	 */
	projectUrl?: string;
	/**
	 * Adds the inline script that starts `GET /v1/consent/init` while the
	 * app's bundle downloads. `false` leaves it out, and the static banner
	 * with it. An object sets `credentials`, `journey`, `overrides`,
	 * `storageKey` or `experiment` on the early request; match what you pass
	 * `provideInth()`.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/**
	 * Puts the stock choice banner and its stylesheets in the page, hidden,
	 * so it shows before the app has loaded. `false` keeps only the early
	 * `/v1/consent/init` script.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
	/**
	 * Where `.env`, `.env.local`, `.env.production` and
	 * `.env.production.local` are read from.
	 *
	 * @default process.cwd()
	 */
	root?: string;
	/** Where messages go. @default console */
	logger?: FirstPaintLogger;
	/** Custom fetch implementation for tests. @internal */
	fetch?: typeof globalThis.fetch;
}

/** Options accepted by {@link addFirstPaint}. */
export interface AddFirstPaintOptions extends FirstPaintOptions {
	/**
	 * The folder `ng build` wrote the browser files to, such as
	 * `dist/my-app/browser`. Relative to `root`.
	 */
	outputPath: string;
	/**
	 * The page to change, relative to `outputPath`.
	 *
	 * @default 'index.html'
	 */
	index?: string;
}

/** What {@link addFirstPaint} wrote. */
export interface FirstPaintResult {
	/** The page it read and wrote. */
	file: string;
	/** Whether the page has the early `/v1/consent/init` script. */
	initPrefetch: boolean;
	/** Whether the page has the static banner. */
	staticBanner: boolean;
}

let cachedRenderer: StaticBannerRenderer | undefined;
/**
 * The shared static banner renderer with `@inth/sdk/ui`'s class maps, which
 * `@inth/angular`'s banner renders with too, so the static banner and the
 * app's match class for class. It gives a page stylesheets only with a
 * banner to style: without one, the app's surfaces load their own.
 */
const getAngularStaticBannerRenderer = (): StaticBannerRenderer => {
	if (cachedRenderer) {
		return cachedRenderer;
	}
	const renderer = createStaticBannerRenderer({
		classNames: {
			banner: bannerStyles,
			button: buttonStyles,
			card: cardStyles,
			drawer: drawerStyles,
			expand: expandStyles,
			legalLinks: legalLinkStyles,
			pill: pillStyles,
			surface: surfaceStyles,
		},
		sheets: {
			banner: bannerSheet,
			button: buttonSheet,
			card: cardSheet,
			drawer: drawerSheet,
			parts: partsSheet,
			pill: pillSheet,
			surface: surfaceSheet,
			tokens: tokensSheet,
		},
	});
	cachedRenderer = {
		...renderer,
		staticBannerSheets: (markup) =>
			markup === undefined
				? []
				: (renderer.staticBannerSheets?.(markup) ??
					renderer.STATIC_BANNER_SHEETS),
	};
	return cachedRenderer;
};

/**
 * Emits each sheet as `<style data-inth-styles="<id>">`, the element
 * `@inth/angular`'s surfaces add their sheets in. The app finds them in
 * `<head>` and keeps them instead of loading its own copy, so the page
 * holds each sheet once and the app's banner paints styled at once.
 *
 * @internal
 */
export const renderAngularStaticBannerSheets = (
	sheets: readonly StaticBannerSheet[]
): string =>
	sheets
		.map(
			({ css, id }) =>
				`<style data-inth-styles="${id}">${css.replaceAll('</style', '<\\/style')}</style>`
		)
		.join('');

/**
 * Adds the early `/v1/consent/init` script and the static banner to a page
 * a client-rendered Angular app's build wrote.
 *
 * The banner is the stock choice banner for the policy that covers the
 * most territories, in the language of `<html lang>`, or English. An
 * inline script shows it when the early `/v1/consent/init` names the same
 * policy, language, wording and branding, and the visitor has no stored
 * choice; any other answer removes it. When the app loads,
 * `<inth-consent-banner>` takes its place.
 *
 * A page that already has the script or the banner comes back unchanged,
 * so running the step twice is safe. A manifest that cannot be fetched
 * logs a warning and leaves the banner out.
 *
 * @param html - The page, such as `dist/my-app/browser/index.html`.
 * @param options - Project URL, `initPrefetch`, `staticBanner` and `root`.
 * @returns The page with what applies, or `html` when nothing does.
 * @example
 * ```ts
 * const page = await transformFirstPaintHtml(html, {
 * 	projectUrl: 'https://my-project.inth.app',
 * });
 * ```
 */
export const transformFirstPaintHtml = async function transformFirstPaintHtml(
	html: string,
	options: FirstPaintOptions = {}
): Promise<string> {
	const logger = options.logger ?? console;
	if (html.includes(PREFETCH_MARKER) || html.includes(STATIC_BANNER_MARKER)) {
		logger.info(
			`${LABEL}: the page already has the early /v1/consent/init script or the static banner, so it is left as it is.`
		);
		return html;
	}
	const root = resolve(options.root ?? process.cwd());
	const projectUrl =
		options.projectUrl ??
		readBuildEnv([FIRST_PAINT_PROJECT_URL_ENV], { mode: 'production', root });
	if (!projectUrl) {
		logger.warn(
			`${LABEL}: no project URL is set, so the page is left as it is. Pass projectUrl or set ${FIRST_PAINT_PROJECT_URL_ENV}.`
		);
		return html;
	}
	const plugin = createConsentManifestPlugin(
		{
			fetch: options.fetch,
			initPrefetch: options.initPrefetch,
			projectUrl,
			staticBanner: options.staticBanner,
		},
		{
			// Nothing in the build imports `@inth/sdk/generated`: the Angular
			// CLI never runs this as a Vite plugin.
			consentChunkGroups: false,
			envNames: [FIRST_PAINT_PROJECT_URL_ENV],
			label: LABEL,
			// `provideInth()` runs the policies session, which reads schema 3.
			manifestSchema: 3,
			staticBanner: {
				// `addFirstPaint()` checks the build loads `<inth-consent-banner>`.
				findBanner: () => true,
				loadRenderer: () => getAngularStaticBannerRenderer(),
				renderSheets: renderAngularStaticBannerSheets,
			},
		}
	);
	// The page is the output of a production client build, as the plugin
	// sees one in `vite build`.
	plugin.configResolved({
		command: 'build',
		logger,
		mode: 'production',
		root,
	});
	const out = await plugin.transformIndexHtml(html, { bundle: {}, chunk: {} });
	return out ?? html;
};

/**
 * The `<inth-consent-banner>` selector, as compiled. The Angular CLI's
 * minifier writes string literals as template literals.
 */
const BANNER_SELECTOR = /["'\x60]inth-consent-banner["'\x60]/u;
/** A page's module scripts. */
const MODULE_SCRIPT =
	/<script\b[^>]*\bsrc=["'](?<src>[^"']+\.m?js)["'][^>]*>/giu;
/** A static `import` of a sibling chunk; `import("./x.js")` is lazy and skipped. */
const STATIC_IMPORT =
	/(?:\bfrom|\bimport)\s*["'\x60](?<specifier>\.{1,2}\/[^"'\x60]+\.m?js)["'\x60]/gu;

/**
 * Whether the scripts `html` loads, and the chunks they import statically,
 * hold `<inth-consent-banner>`. A banner only on a lazily loaded route
 * would not take over from the static one until that route loads, so it
 * does not count.
 *
 * @internal
 */
export const pageLoadsConsentBanner = async function pageLoadsConsentBanner(
	html: string,
	outputPath: string
): Promise<boolean> {
	const root = resolve(outputPath);
	const queue = [...html.matchAll(MODULE_SCRIPT)].flatMap(({ groups }) => {
		const src = groups?.src;
		return src && !/^(?:[a-z]+:)?\/\//iu.test(src)
			? [join(root, src.replace(/^\/+/u, '').split(/[?#]/u)[0] ?? '')]
			: [];
	});
	const seen = new Set<string>();
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (seen.has(file) || relative(root, file).startsWith(`..${sep}`)) {
			continue;
		}
		seen.add(file);
		let code: string;
		try {
			// oxlint-disable-next-line no-await-in-loop -- Walks the import graph one file at a time and stops at the first match.
			code = await readFile(file, 'utf8');
		} catch {
			continue;
		}
		if (BANNER_SELECTOR.test(code)) {
			return true;
		}
		for (const { groups } of code.matchAll(STATIC_IMPORT)) {
			const specifier = groups?.specifier;
			if (specifier) {
				queue.push(resolve(dirname(file), specifier));
			}
		}
	}
	return false;
};

/**
 * Runs {@link transformFirstPaintHtml} over the `index.html` that `ng build`
 * wrote, and writes it back. Run it after every production build of a
 * client-rendered app.
 *
 * The static banner goes in only when the page's first-load scripts include
 * `<inth-consent-banner>`, which takes over from it. A build without one
 * gets the early `/v1/consent/init` script alone.
 *
 * @param options - `outputPath`, plus the options of
 * {@link transformFirstPaintHtml}.
 * @returns The page written, and what it holds.
 * @throws {Error} When the page cannot be read or written.
 * @example
 * ```js
 * // scripts/first-paint.mjs, run after `ng build`.
 * import { addFirstPaint } from '@inth/angular/first-paint';
 *
 * // Reads INTH_PROJECT_URL, for example from `.env`.
 * await addFirstPaint({ outputPath: 'dist/my-app/browser' });
 * ```
 */
export const addFirstPaint = async function addFirstPaint(
	options: AddFirstPaintOptions
): Promise<FirstPaintResult> {
	const logger = options.logger ?? console;
	const root = resolve(options.root ?? process.cwd());
	const outputPath = resolve(root, options.outputPath);
	const file = join(outputPath, options.index ?? 'index.html');
	const html = await readFile(file, 'utf8');
	let { staticBanner } = options;
	if (
		staticBanner !== false &&
		!html.includes(STATIC_BANNER_MARKER) &&
		!(await pageLoadsConsentBanner(html, outputPath))
	) {
		staticBanner = false;
		logger.info(
			`${LABEL}: ${relative(root, file)} loads no <inth-consent-banner> up front, so it gets no static banner.`
		);
	}
	const out = await transformFirstPaintHtml(html, {
		...options,
		root,
		staticBanner,
	});
	if (out !== html) {
		await writeFile(file, out);
	}
	return {
		file,
		initPrefetch: out.includes(PREFETCH_MARKER),
		staticBanner: out.includes(STATIC_BANNER_MARKER),
	};
};
