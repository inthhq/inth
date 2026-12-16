import { posix } from 'node:path';

import { convertMdxToMarkdown } from 'leadtype/convert';
import { defaultRemarkPlugins, remarkInclude } from 'leadtype/remark';

/** Restore includes omitted by leadtype 0.2.1's filtered source mirror. */
export const restorePackageDocIncludes = async (
	markdown: string,
	sourcePath: string
): Promise<string> => {
	const content = markdown.includes('[Error: Could not include file')
		? (
				await convertMdxToMarkdown(sourcePath, [
					remarkInclude,
					...defaultRemarkPlugins,
				])
			).markdown
		: markdown;
	if (content.includes('[Error:')) {
		throw new Error(`Incomplete documentation conversion: ${sourcePath}`);
	}
	return content;
};

const isRootRelative = (url: string): boolean =>
	url.startsWith('/') && !url.startsWith('//');

const SDK_FRAMEWORK_SLUGS = new Set([
	'next',
	'tanstack-start',
	'react',
	'nuxt',
	'vue',
	'astro',
	'svelte',
	'sveltekit',
	'solid',
	'angular',
	'html',
	'javascript',
	'react-native',
	'swift',
	'android',
]);

const SDK_SECTION_SEGMENTS = new Set([
	'concepts',
	'customization',
	'go',
	'guides',
	'integrations',
	'node',
]);

const SDK_TOP_LEVEL_PAGES = new Set([
	'performance',
	'migrate-from-c15t',
	'examples',
]);

/**
 * Map an internal SDK docs pathname (where source pages assume `/docs/...` and
 * `/docs/frameworks/<fw>/...`) to its published URL on inth.com (`/docs/sdk/...`,
 * with frameworks flattened to `/docs/sdk/<fw>/...`, and `/llms-full.txt` at
 * `/docs/llms-full.txt`).
 */
export const publishedSdkDocPathname = (pathname: string): string => {
	if (pathname === '/llms-full.txt') {
		return '/docs/llms-full.txt';
	}

	const hasMdExt = pathname.endsWith('.md');
	const pathWithoutExt = hasMdExt ? pathname.slice(0, -3) : pathname;
	const mdExt = hasMdExt ? '.md' : '';

	if (!pathWithoutExt.startsWith('/docs/')) {
		return pathname;
	}

	const afterDocs = pathWithoutExt.slice('/docs/'.length);
	const segments = afterDocs.split('/').filter(Boolean);
	const [first, second, ...rest] = segments;

	if (!first || first === 'sdk') {
		return pathname;
	}

	if (first === 'frameworks') {
		if (!second || second === 'index') {
			return `/docs/sdk/frameworks${mdExt}`;
		}
		if (SDK_FRAMEWORK_SLUGS.has(second)) {
			const tail = rest.length > 0 ? `/${rest.join('/')}` : '';
			return `/docs/sdk/${second}${tail}${mdExt}`;
		}
		return `/docs/sdk/frameworks/${[second, ...rest].join('/')}${mdExt}`;
	}

	if (SDK_SECTION_SEGMENTS.has(first)) {
		return `/docs/sdk/${segments.join('/')}${mdExt}`;
	}

	if (segments.length === 1 && SDK_TOP_LEVEL_PAGES.has(first)) {
		return `/docs/sdk/${first}${mdExt}`;
	}

	if (afterDocs === 'cli/commands/mobile-manifest') {
		return `/docs/sdk/${afterDocs}${mdExt}`;
	}

	return pathname;
};

const toPublishedSiteHref = (parsed: URL): string => {
	const mapped = new URL(parsed.href);
	mapped.pathname = publishedSdkDocPathname(mapped.pathname);
	return mapped.href;
};

/**
 * Resolve site documentation URLs to version-matched files when bundled.
 * Pages missing from the package's filtered bundle point at `siteOrigin`,
 * the docs site for the package's release.
 */
export const packageDocLink = (
	url: string,
	fromFile: string,
	bundledFiles: ReadonlySet<string>,
	siteOrigin: string
): string => {
	const isRelative = url.startsWith('./') || url.startsWith('../');
	if (!isRelative && !/^\/docs(?:\/|[?#]|$)/u.test(url)) {
		// Other site paths, such as /llms-full.txt, do not exist inside the
		// package, so they point at the website.
		return isRootRelative(url)
			? toPublishedSiteHref(new URL(url, siteOrigin))
			: url;
	}
	const parsed = new URL(url, `${siteOrigin}/docs/${fromFile}`);
	const route = parsed.pathname.replace(/^\/docs\/?/u, '').replace(/\/$/u, '');
	const target = [
		route.replace(/\.mdx$/u, '.md'),
		route ? `${route}.md` : 'index.md',
		`${route}/index.md`,
	].find((candidate) => bundledFiles.has(candidate));
	if (!target) {
		return isRelative && posix.extname(parsed.pathname)
			? url
			: toPublishedSiteHref(parsed);
	}
	const relative = posix.relative(posix.dirname(fromFile), target);
	return `${relative.startsWith('.') ? relative : `./${relative}`}${parsed.search}${parsed.hash}`;
};

/**
 * Docs site the copyable prompts name. The prompt component copies its text
 * verbatim, so prompts carry absolute URLs that still work once pasted into
 * an agent outside the site.
 */
export const PROMPT_DOCS_ORIGIN = 'https://inth.com';

const escapeRegExp = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * Docs paths in prompt text, either root-relative or on
 * {@link PROMPT_DOCS_ORIGIN}. A path starts after whitespace, an opening
 * bracket or a quote, and stops before closing punctuation, so
 * "/docs/migrate-from-c15t.md." keeps its sentence's full stop. The Markdown
 * converter wraps absolute URLs in angle brackets; the optional groups
 * capture them so a bundled path loses them.
 */
const promptDocPath = new RegExp(
	`(?<=^|[\\s([<'"\`])(<?)((?:${escapeRegExp(PROMPT_DOCS_ORIGIN)})?\\/docs(?:[/?#][^\\s)\\]>'"\`]*?)?)(?=[.,;:!?]*(?:[\\s)\\]>'"\`]|$))(>?)`,
	'gu'
);

/**
 * Rewrite docs paths inside a copyable prompt, such as
 * `https://inth.com/docs/migrate-from-c15t.md`. In a package
 * bundle they become the bundled file, relative to the page holding the
 * prompt, because those docs match the installed version. Absolute URLs to
 * pages outside the bundle stay as written; root-relative paths point at
 * `siteOrigin`.
 */
export const packagePromptLinks = (
	text: string,
	fromFile: string,
	bundledFiles: ReadonlySet<string>,
	siteOrigin: string
): string =>
	text.replace(
		promptDocPath,
		(match, open: string, url: string, close: string) => {
			const absolute = url.startsWith(PROMPT_DOCS_ORIGIN);
			const path = absolute ? url.slice(PROMPT_DOCS_ORIGIN.length) : url;
			const link = packageDocLink(path, fromFile, bundledFiles, siteOrigin);
			if (absolute && !link.startsWith('.')) {
				return `${open}${link}${close}`;
			}
			return open && close ? link : `${open}${link}${close}`;
		}
	);

/**
 * Rewrite root-relative links in a package's AGENTS.md, which sits beside
 * its `docs` directory. Bundled pages become `./docs/` paths; anything else
 * points at `siteOrigin`.
 */
export const packageIndexLinks = (
	markdown: string,
	bundledFiles: ReadonlySet<string>,
	siteOrigin: string
): string =>
	markdown.replace(/(?<=\]\()\/(?!\/)[^)\s]*(?=\))/gu, (url) => {
		const link = packageDocLink(url, 'index.md', bundledFiles, siteOrigin);
		return link.startsWith('./') ? `./docs/${link.slice(2)}` : link;
	});
