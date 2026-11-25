/**
 * Build-time `.astro` prerendering for Storybook.
 *
 * There is no official Astro renderer for Storybook. The community
 * `storybook-astro` package renders through the Vite dev server's HMR
 * channel, so a static `storybook build` — which is what CI serves to the
 * parity runner — has no renderer at all, and it offers no way to populate
 * `Astro.locals`, which every Inth `.astro` component needs. So this
 * plugin does the rendering itself.
 *
 * It boots one Vite server in middleware mode with Astro's own plugins (via
 * `getViteConfig`), which is what makes `.astro` files loadable, then
 * renders every variant in the catalogue through
 * `experimental_AstroContainer` exactly the way `packages/sdk/astro`'s unit
 * tests do — same `resolveOptions`, same `resolveConsentContext`. The
 * results are exposed as one virtual module the stories import.
 *
 * The fragments are static server output, so `<script>` tags are stripped:
 * Astro's build pipeline is what would normally bundle them, and the story
 * boots `@inth/astro/client` itself instead. The JSON config block the
 * banner emits is captured separately and replayed as
 * `window.__inthAstroConfig`, which the client reads before the block.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Plugin, ViteDevServer } from 'vite';

// The same vendor list the React, Svelte and Vue IAB stories mount. The
// parity gate compares the rendered rows, so a different fixture would
// compare different content and tell us nothing.
import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state.ts';
import { recipePageHtml } from '../src/docs-recipe-page.ts';
import type { AstroStoryVariant } from '../src/story-variants.ts';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(storybookDir, '../../..');
const astroPackage = path.resolve(repoRoot, 'packages/sdk/astro');
const astroSrc = path.resolve(astroPackage, 'src');

/**
 * The virtual module this plugin serves, imported by
 * `render-astro-story.ts` to reach the prerendered variants.
 */
export const VIRTUAL_ID = 'virtual:inth-astro-prerendered';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;

/** One prerendered variant, as the browser receives it. */
export interface PrerenderedVariant {
	/** Server-rendered markup, with every `<script>` removed. */
	html: string;
	/** The kernel config the server inlined, replayed on the client. */
	config: unknown;
	/** The resolved integration options the story boots with. */
	options: unknown;
}

const SCRIPT_TAG = /<script\b[^>]*>[\s\S]*?<\/script>/giu;
const CONFIG_BLOCK = /^<script\b[^>]*\bdata-inth-config\b[^>]*>/iu;

/**
 * Pull the kernel config out of the JSON block the banner emits.
 *
 * @param html - The container's raw output.
 * @returns The parsed config, or `{}` when the fragment emitted none.
 */
const extractConfig = function extractConfig(html: string): unknown {
	for (const tag of html.match(SCRIPT_TAG) ?? []) {
		if (!CONFIG_BLOCK.test(tag)) {
			continue;
		}
		const body = tag
			.replace(/^<script\b[^>]*>/iu, '')
			.replace(/<\/script>$/iu, '');
		return JSON.parse(body);
	}
	return {};
};

const COMPONENT_FILES: Record<string, string> = {
	'consent-banner': 'components/prompt.astro',
	'consent-dialog': 'components/panel.astro',
	'consent-dialog-trigger': 'components/panel-link.astro',
	'iab-consent-banner': 'components/iab-prompt.astro',
	'iab-consent-dialog': 'components/iab-panel.astro',
	'opt-out-confirmation': 'components/opt-out-confirmation.astro',
};

/**
 * Astro strips `data-astro-source-*` in production but not in dev. The
 * fragments have to be byte-stable for the parity DOM diff, so they are
 * removed unconditionally.
 */
const stripDevAttributes = function stripDevAttributes(html: string): string {
	return html.replace(/\s+data-astro-source-(?:file|loc)="[^"]*"/gu, '');
};

/** Where the IAB stories' manifest says its vendor list lives. */
const STORY_GVL_URL = 'https://consent.example/gvl';

/**
 * The server render's network: the stories' vendor list for the IAB
 * manifest, and an empty answer for anything else, such as a session report.
 */
const storyFetch = ((input: RequestInfo | URL) =>
	Promise.resolve(
		String(input).startsWith(STORY_GVL_URL)
			? Response.json(mockGVL)
			: new Response(null, { status: 204 })
	)) as typeof fetch;

/**
 * The options of a regime story, as React's stories configure their
 * provider: the prompt's container, the page's legal
 * links and, for the dialog, the stories' vendors.
 */
const promptStoryOptions = function promptStoryOptions(
	variant: AstroStoryVariant,
	story: NonNullable<AstroStoryVariant['prompt']>,
	context: {
		mode: { manifest: (options: { snapshot: unknown }) => unknown };
		snapshot: unknown;
		vendors: unknown;
	}
): Record<string, unknown> {
	return {
		colorScheme: 'light',
		consentCategories: variant.options?.consentCategories,
		legalLinks: {
			cookiePolicy: { href: '#cookies' },
			privacyPolicy: { href: '#privacy' },
		},
		mode: context.mode.manifest({ snapshot: context.snapshot }),
		presentation: {
			prompt: {
				blockUntilChoice: story.blockUntilChoice,
				container: story.container,
				edgeStyle: story.edgeStyle,
			},
		},
		projectUrl: 'https://consent.example',
		routePrefix: false,
		ui: variant.ui ?? 'react',
		vendors: story.dialog ? context.vendors : undefined,
	};
};

const buildVariantOptions = function buildVariantOptions(
	variant: AstroStoryVariant,
	context: {
		mode: { manifest: (options: { snapshot: unknown }) => unknown };
		promptSnapshot?: unknown;
		storyIABSnapshot: unknown;
		storyOptOutSnapshot: unknown;
		storySnapshot: unknown;
		storybook: {
			storybookIABPresentation: unknown;
			storybookPresentation: {
				prompt: Record<string, unknown>;
			};
			storybookVendors: unknown;
		};
	}
): Record<string, unknown> {
	const {
		mode,
		storyIABSnapshot,
		storyOptOutSnapshot,
		storySnapshot,
		storybook,
	} = context;
	if (variant.prompt) {
		return promptStoryOptions(variant, variant.prompt, {
			mode,
			snapshot: context.promptSnapshot,
			vendors: storybook.storybookVendors,
		});
	}
	const presentation =
		variant.options?.policy === 'opt-out'
			? variant.options?.presentation
			: {
					...storybook.storybookPresentation,
					...variant.options?.presentation,
					prompt: {
						...storybook.storybookPresentation.prompt,
						...variant.options?.presentation?.prompt,
					},
				};
	const astroOptions: Record<string, unknown> = {
		colorScheme: variant.options?.colorScheme ?? 'light',
		consentCategories: variant.options?.consentCategories,
		legalLinks: variant.options?.legalLinks,
		mode: mode.manifest({
			snapshot:
				variant.options?.policy === 'opt-out'
					? storyOptOutSnapshot
					: storySnapshot,
		}),
		presentation,
		projectUrl: 'https://consent.example',
		reloadOnConsentRevoked: variant.options?.reloadOnConsentRevoked,
		routePrefix: false,
		ui: variant.ui ?? 'react',
	};
	if (variant.options?.iab) {
		astroOptions.presentation = storybook.storybookIABPresentation;
		// The server needs the list to render the banner at all, and
		// the policy pack is what makes the runtime's model `iab`.
		astroOptions.iab = { cmpId: 160, gvl: mockGVL };
		astroOptions.consentCategories = ['necessary', 'marketing'];
		astroOptions.mode = mode.manifest({ snapshot: storyIABSnapshot });
	}
	return astroOptions;
};

const variantHeaders = function variantHeaders(
	variant: AstroStoryVariant
): Headers {
	const gpc =
		variant.prompt?.gpc === true ||
		variant.openOptOutConfirmation === 'signal' ||
		variant.optOutState === 'gpc' ||
		variant.optOutState === 'signal';
	return new Headers(gpc ? { 'sec-gpc': '1' } : {});
};

/** Where `<PrivacyChoicesLink />` lives, for the regime pages. */
const PRIVACY_CHOICES_LINK_FILE = 'components/privacy-choices-link.astro';

/**
 * The page under a regime story, as React's stories render it: a
 * heading, the page text and the persistent `<PrivacyChoicesLink />`, then
 * the prompt and, for the dialog stories, `<ConsentDialog />`. The dialog
 * stories' EU and US opt-in pages link the dialog themselves, with a plain
 * button the story wires up the way React's `SettingsLink` calls
 * `setActiveUI`.
 */
const promptPage = async function promptPage(
	story: NonNullable<AstroStoryVariant['prompt']>,
	prompt: string,
	renderPart: (
		file: string,
		props: Record<string, unknown>,
		slots?: Record<string, string>
	) => Promise<string>,
	clean: (html: string) => string
): Promise<string> {
	const settings: Partial<Record<string, string>> = story.dialog
		? { eu: 'Privacy settings', 'us-opt-in': 'Your Privacy Choices' }
		: {};
	const label = settings[story.region];
	const links = [
		label
			? `<button type="button" data-testid="consent-dialog-trigger" style="background:none;border:0;color:inherit;cursor:pointer;font:inherit;padding:0;text-decoration:underline">${label}</button>`
			: '',
		label ? '' : clean(await renderPart(PRIVACY_CHOICES_LINK_FILE, {})),
	].join('');
	const dialog = story.dialog
		? clean(await renderPart(COMPONENT_FILES['consent-dialog'] as string, {}))
		: '';
	// React's banner page lists the site's own links and leaves the footer
	// in flow; its dialog page drops them and lays the footer out in a row.
	return [
		'<main style="font-family:system-ui,sans-serif;line-height:1.6;margin:0 auto;max-width:720px;min-height:160vh;padding:48px 24px">',
		'<h1>Acme Outdoor</h1>',
		'<p>Tents, packs and stoves for every season. Browse the catalogue, read the field guides, or find a store near you.</p>',
		story.dialog
			? `<footer style="display:flex;gap:24px;margin-top:48px">${links}</footer>`
			: `<p><a href="#catalogue">Catalogue</a> · <a href="#guides">Field guides</a></p><footer style="margin-top:48px">${links}</footer>`,
		'</main>',
		prompt,
		dialog,
	].join('');
};

const renderVariants = async function renderVariants(
	variants: readonly AstroStoryVariant[]
): Promise<Record<string, PrerenderedVariant>> {
	// Imported lazily: pulling Astro's config entrypoint in at module scope
	// would load it for every Storybook process, including the browser build
	// that never renders anything.
	const [{ createServer }, { getViteConfig }, { experimental_AstroContainer }] =
		await Promise.all([
			import('vite'),
			import('astro/config'),
			import('astro/container'),
		]);

	// Rooted at `packages/sdk/astro`, not the repo root: Vite externalises
	// Astro's own runtime (`astro/compiler-runtime`) and resolves it from
	// the server root, and `astro` is a dependency of that package alone.
	const configFn = getViteConfig({}, { root: astroPackage });
	// `serve` rather than `build`: under `build` Vite externalises Astro's
	// runtime and then resolves it from the server root instead of the
	// importing `.astro` file, which fails in a workspace where `astro` is a
	// dependency of `packages/sdk/astro` alone.
	const viteConfig = await configFn({ command: 'serve', mode: 'development' });
	// `getViteConfig` is shaped for Vitest; the test block means nothing to a
	// plain dev server and Vite rejects unknown top-level keys.
	delete (viteConfig as { test?: unknown }).test;

	let server: ViteDevServer | undefined;
	try {
		server = await createServer({
			...viteConfig,
			appType: 'custom',
			logLevel: 'error',
			server: { hmr: false, middlewareMode: true },
		});

		const [serverModule, integration, mode, storybook, schema, policies] =
			await Promise.all([
				server.ssrLoadModule(path.join(astroSrc, 'server.ts')),
				server.ssrLoadModule(path.join(astroSrc, 'integration.ts')),
				server.ssrLoadModule(path.join(astroSrc, 'mode.ts')),
				server.ssrLoadModule(
					path.resolve(astroSrc, '../../../../apps/storybook-consent-policy.ts')
				),
				server.ssrLoadModule(
					path.resolve(astroSrc, '../../schema/src/types.ts')
				),
				server.ssrLoadModule(
					path.resolve(storybookDir, '../src/region-policies.ts')
				),
			]);
		// The stories' policy as a manifest the server resolves: a static
		// build renders the banner with no backend and no testing mode.
		// An IAB rule is valid only in a manifest with IAB on. Its vendor list
		// URL is answered with the stories' list: the build fetches nothing.
		const snapshotOf = (policyRules: unknown[], iab?: unknown) =>
			schema.buildConsentManifestFromConfig({
				branding: 'inth',
				iab,
				policyRules,
			});
		const [storySnapshot, storyIABSnapshot, storyOptOutSnapshot] =
			await Promise.all([
				snapshotOf([storybook.storybookPolicy]),
				snapshotOf([storybook.storybookIABPolicy], {
					cmpId: 160,
					enabled: true,
					endpoint: STORY_GVL_URL,
				}),
				snapshotOf([storybook.storybookOptOutPolicy]),
			]);
		const container = await experimental_AstroContainer.create();

		const out: Record<string, PrerenderedVariant> = {};
		for (const variant of variants) {
			const file = COMPONENT_FILES[variant.component];
			if (!file) {
				throw new Error(`Unknown Astro component: ${variant.component}`);
			}
			// oxlint-disable-next-line no-await-in-loop -- One shared container.
			const component = await server.ssrLoadModule(path.join(astroSrc, file));
			const story = variant.prompt;
			const promptSnapshot = story
				? // oxlint-disable-next-line no-await-in-loop -- One rule per story.
					await snapshotOf([
						policies.regionPolicy(
							storybook.storybookPolicy,
							story.region,
							story.dialog === true
						),
					])
				: undefined;
			const astroOptions = buildVariantOptions(variant, {
				mode,
				promptSnapshot,
				storyIABSnapshot,
				storyOptOutSnapshot,
				storySnapshot,
				storybook,
			});
			const resolved = integration.resolveOptions(astroOptions);
			// oxlint-disable-next-line no-await-in-loop -- See above.
			const locals = await serverModule.resolveConsentContext({
				fetch: storyFetch,
				headers: variantHeaders(variant),
				options: resolved,
			});
			const renderPart = async (
				partFile: string,
				props: Record<string, unknown>,
				slots?: Record<string, string>
			) => {
				const part = await server?.ssrLoadModule(path.join(astroSrc, partFile));
				return container.renderToString(part?.default, {
					locals: { inth: locals },
					props,
					slots,
				});
			};
			// oxlint-disable-next-line no-await-in-loop -- See above.
			const raw = await container.renderToString(component.default, {
				locals: { inth: locals },
				props: variant.props ?? {},
				slots: variant.slots,
			});
			const clean = (html: string) =>
				stripDevAttributes(html.replace(SCRIPT_TAG, '')).trim();
			let html = clean(raw);
			if (
				variant.withOptOutLink ||
				variant.openOptOutConfirmation === 'signal'
			) {
				// oxlint-disable-next-line no-await-in-loop -- One shared container.
				const link = await renderPart(
					COMPONENT_FILES['consent-dialog-trigger'] as string,
					{ right: 'opt-out' }
				);
				html = `${clean(link)}${html}`;
			}
			if (variant.withPrivacyChoicesLink) {
				// oxlint-disable-next-line no-await-in-loop -- One shared container.
				const link = await renderPart(PRIVACY_CHOICES_LINK_FILE, {});
				html = `${clean(link)}${html}`;
			}
			if (variant.withDialog) {
				// oxlint-disable-next-line no-await-in-loop -- One shared container.
				const dialog = await renderPart(
					COMPONENT_FILES['consent-dialog'] as string,
					{}
				);
				html = `${html}${clean(dialog)}`;
			}
			if (variant.recipePage) {
				// oxlint-disable-next-line no-await-in-loop -- See above.
				const [trigger, dialog] = await Promise.all([
					renderPart(
						COMPONENT_FILES['consent-dialog-trigger'] as string,
						{},
						{ default: 'Privacy settings' }
					),
					renderPart(COMPONENT_FILES['consent-dialog'] as string, {}),
				]);
				html = recipePageHtml({
					preferencesControl: clean(trigger),
					recipe: `${html}${clean(dialog)}`,
				});
			}
			if (story) {
				// oxlint-disable-next-line no-await-in-loop -- See above.
				html = await promptPage(story, html, renderPart, clean);
			}
			out[variant.id] = {
				config: extractConfig(raw),
				html,
				options: resolved,
			};
		}
		return out;
	} finally {
		await server?.close();
	}
};

/**
 * Prerender every catalogued `.astro` variant and serve the result as
 * {@link VIRTUAL_ID}.
 *
 * @param variants - The story catalogue.
 * @returns A Vite plugin.
 */
export const astroPrerender = function astroPrerender(
	variants: readonly AstroStoryVariant[]
): Plugin {
	let pending: Promise<Record<string, PrerenderedVariant>> | undefined;

	return {
		enforce: 'pre',
		async load(id: string) {
			if (id !== RESOLVED_VIRTUAL_ID) {
				return;
			}
			pending ??= renderVariants(variants);
			const rendered = await pending;
			return `export default ${JSON.stringify(rendered)};`;
		},
		name: 'inth:astro-prerender',
		resolveId(id: string) {
			return id === VIRTUAL_ID ? RESOLVED_VIRTUAL_ID : undefined;
		},
	};
};
