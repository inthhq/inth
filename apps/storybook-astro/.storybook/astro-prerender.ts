/**
 * Build-time `.astro` prerendering for Storybook on the policies session.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Plugin, ViteDevServer } from 'vite';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state.ts';
import type {
	StorybookOptOutSeedKind,
	StorybookSessionOptions,
} from '../../storybook-session-policy.ts';
import { recipePageHtml } from '../src/docs-recipe-page.ts';
import type { AstroStoryVariant } from '../src/story-variants.ts';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(storybookDir, '../../..');
const astroPackage = path.resolve(repoRoot, 'packages/sdk/astro');
const astroSrc = path.resolve(astroPackage, 'src');

export const VIRTUAL_ID = 'virtual:inth-astro-prerendered';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;

export interface PrerenderedVariant {
	html: string;
	config: unknown;
	options: unknown;
}

const SCRIPT_TAG = /<script\b[^>]*>[\s\S]*?<\/script>/giu;
const CONFIG_BLOCK = /^<script\b[^>]*\bdata-inth-config\b[^>]*>/iu;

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

const stripDevAttributes = function stripDevAttributes(html: string): string {
	return html.replace(/\s+data-astro-source-(?:file|loc)="[^"]*"/gu, '');
};

const STORY_GVL_URL = 'https://consent.example/gvl';

const mapOptOutState = (
	state: AstroStoryVariant['optOutState']
): StorybookOptOutSeedKind | undefined => {
	if (state === 'request-confirmed') {
		return 'confirmed';
	}
	return state;
};

const promptPresentationOf = (
	variant: AstroStoryVariant
): StorybookSessionOptions['presentation'] => {
	const promptPres = variant.options?.presentation?.prompt as
		| {
				blockUntilChoice?: boolean;
				container?: StorybookSessionOptions['presentation'] extends infer P
					? P extends { container: infer C }
						? C
						: never
					: never;
				edgeStyle?: 'inset' | 'flush';
		  }
		| undefined;
	if (!promptPres?.blockUntilChoice && !promptPres?.container) {
		return undefined;
	}
	return {
		block: promptPres.blockUntilChoice ?? false,
		close: false,
		container: promptPres.container ?? {
			position: 'start',
			type: 'card',
		},
		edgeStyle: promptPres.edgeStyle ?? 'inset',
	};
};

const sessionOptionsForVariant = (
	variant: AstroStoryVariant
): StorybookSessionOptions => {
	if (variant.options?.iab) {
		return { iab: true, territory: 'DE' };
	}
	if (variant.prompt) {
		return {
			gpc: variant.prompt.gpc,
			place: variant.prompt.region === 'eu' ? 'DE' : 'US-CA',
			presentation: {
				block: variant.prompt.blockUntilChoice ?? false,
				close: false,
				container: variant.prompt.container,
				edgeStyle: variant.prompt.edgeStyle ?? 'inset',
			},
		};
	}
	if (
		variant.options?.policy === 'opt-out' ||
		variant.openOptOutConfirmation ||
		variant.optOutState
	) {
		const optOut =
			mapOptOutState(variant.optOutState) ??
			(variant.openOptOutConfirmation === 'signal' ? 'signal' : undefined);
		const isGpc =
			optOut === 'gpc' ||
			optOut === 'signal' ||
			variant.openOptOutConfirmation === 'signal';
		return {
			gpc: isGpc,
			optOut,
			place: 'US-CA',
		};
	}
	return {
		place: 'DE',
		presentation: promptPresentationOf(variant),
	};
};

const buildVariantOptions = function buildVariantOptions(
	variant: AstroStoryVariant,
	storybook: {
		storybookIABPresentation: unknown;
		storybookPresentation: {
			prompt: Record<string, unknown>;
		};
	}
): Record<string, unknown> {
	if (variant.prompt) {
		return {
			colorScheme: 'light',
			consentCategories: variant.options?.consentCategories,
			legalLinks: {
				cookiePolicy: { href: '#cookies' },
				privacyPolicy: { href: '#privacy' },
			},
			mode: { type: 'hosted' },
			presentation: {
				prompt: {
					blockUntilChoice: variant.prompt.blockUntilChoice,
					container: variant.prompt.container,
					edgeStyle: variant.prompt.edgeStyle,
				},
			},
			projectUrl: 'https://consent.example',
			reloadOnConsentRevoked: false,
			routePrefix: false,
			ui: variant.ui ?? 'react',
		};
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
		mode: { type: 'hosted' },
		presentation,
		projectUrl: 'https://consent.example',
		reloadOnConsentRevoked: variant.options?.reloadOnConsentRevoked ?? false,
		routePrefix: false,
		ui: variant.ui ?? 'react',
	};
	if (variant.options?.iab) {
		astroOptions.presentation = storybook.storybookIABPresentation;
		astroOptions.iab = { cmpId: 160, gvl: mockGVL };
		astroOptions.consentCategories = ['necessary', 'marketing'];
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

const PRIVACY_CHOICES_LINK_FILE = 'components/privacy-choices-link.astro';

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
	const [{ createServer }, { getViteConfig }, { experimental_AstroContainer }] =
		await Promise.all([
			import('vite'),
			import('astro/config'),
			import('astro/container'),
		]);

	const configFn = getViteConfig({}, { root: astroPackage });
	const viteConfig = await configFn({ command: 'serve', mode: 'development' });
	delete (viteConfig as { test?: unknown }).test;

	let server: ViteDevServer | undefined;
	try {
		server = await createServer({
			...viteConfig,
			appType: 'custom',
			logLevel: 'error',
			server: { hmr: false, middlewareMode: true },
		});

		const [
			serverModule,
			integration,
			storybook,
			sessionPolicy,
			coreSession,
			coreTesting,
		] = await Promise.all([
			server.ssrLoadModule(path.join(astroSrc, 'server.ts')),
			server.ssrLoadModule(path.join(astroSrc, 'integration.ts')),
			server.ssrLoadModule(
				path.resolve(astroSrc, '../../../../apps/storybook-consent-policy.ts')
			),
			server.ssrLoadModule(
				path.resolve(astroSrc, '../../../../apps/storybook-session-policy.ts')
			),
			server.ssrLoadModule(
				path.resolve(astroSrc, '../../core/src/session/index.ts')
			),
			server.ssrLoadModule(
				path.resolve(astroSrc, '../../core/src/testing.ts')
			),
		]);

		const sessionFactory = sessionPolicy.createStorybookSessionFactory({
			createSessionTestingTransport: coreTesting.createSessionTestingTransport,
			policyPacks: coreSession.policyPacks,
		});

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
			const astroOptions = buildVariantOptions(variant, storybook);
			const resolved = integration.resolveOptions(astroOptions);
			const transport = sessionFactory.createTransport(
				sessionOptionsForVariant(variant)
			);
			const storyFetch = (async (input: RequestInfo | URL) => {
				const url = new URL(String(input), 'https://consent.example');
				if (url.href.startsWith(STORY_GVL_URL)) {
					return Response.json(mockGVL);
				}
				if (url.pathname.endsWith('/v1/consent/init')) {
					const payload = await transport.init({
						lang: url.searchParams.get('lang') ?? undefined,
					});
					return Response.json(payload);
				}
				if (url.pathname.endsWith('/v1/consent/state')) {
					const payload = await transport.state({});
					return Response.json(payload);
				}
				return new Response(null, { status: 204 });
			}) as typeof fetch;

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
