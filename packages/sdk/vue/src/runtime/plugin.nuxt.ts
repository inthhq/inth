import { importChunk } from '@inth/sdk/runtime/import-chunk';
import {
	buildColorSchemeScript,
	setupColorScheme,
} from '@inth/sdk/ui/utils/color-scheme';
import { defu } from 'defu';
import { computed, h, markRaw, render, shallowRef, toRaw, watch } from 'vue';

import {
	defineNuxtPlugin,
	showError,
	useAppConfig,
	useHead,
	useRequestEvent,
	useRequestHeaders,
	useRequestURL,
	useRuntimeConfig,
	useState as useNuxtState,
} from '#imports';

import { COLOR_SCHEME_SCRIPT_KEY } from './color-scheme-script-key';
import { loadConsentBanner } from './components/lazy-prompt';
import { createDeferredContext } from './deferred/create-deferred-context';
import type { NuxtConsentBoot } from './deferred/deferred-boot.model';
import type { NuxtEngineInput } from './deferred/engine';
import { isDeferredBannerModule } from './deferred/is-deferred-banner-module';
import {
	INIT_HEADER_NAMES,
	pickAllowedInitHeaders,
} from './init-headers.model';
import { isSharedNuxtRender } from './is-shared-nuxt-render';
import {
	readNuxtMode,
	readNuxtRoutePrefix,
	resolvesOnServer,
} from './nuxt-mode';
import type { NuxtConsentModeConfig } from './nuxt-mode';
import { provideVueConsentContext } from './provide-vue-consent-context';
import type { NuxtConsentRequest } from './resolve-nuxt-consent';
import type { NuxtFirstPaint } from './session-first-paint.model';
import { SessionRequiredLinks } from './session-parts';
import { TOKENS_STYLE_ID } from './tokens-style-id';
import { consentConfigKey } from './utils/consent-symbols.model';
import type {
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from './vue-consent-kernel-context.model';

export { withClientData } from './with-client-data';

const loadEngineChunk = () =>
	importChunk(
		() => import('./deferred/engine'),
		(module) =>
			typeof module.createNuxtEngineContext === 'function'
				? module.createNuxtEngineContext
				: undefined
	);

/**
 * The `<body>`-end script that starts `scripts` entries whose first-paint
 * gate is open, or `undefined` when none starts.
 *
 * @internal
 */
export const serverScriptStartHead = async function serverScriptStartHead(
	config: Partial<RuntimeConsentConfig>,
	firstPaint: NuxtFirstPaint
) {
	if (!config.scripts?.length || firstPaint.payload.firstLayer !== 'none') {
		return;
	}
	let code: string | undefined;
	try {
		const { serverScriptStart } =
			await import('@inth/sdk/runtime/script-server-start');
		code = serverScriptStart({
			...config,
			prefetch: {
				initialFirstPaint: firstPaint.payload,
				initialPolicyPending: false,
				initialScriptRegistry: firstPaint.init.scriptRegistry,
				now: firstPaint.now,
			},
		});
	} catch {
		return;
	}
	if (!code) {
		return;
	}
	const tag: {
		innerHTML: string;
		key: string;
		nonce?: string;
		tagPosition: 'bodyClose';
	} = { innerHTML: code, key: 'inth-server-start', tagPosition: 'bodyClose' };
	if (config.nonce) {
		tag.nonce = config.nonce;
	}
	return { script: [tag] };
};

const rendersOnServer = function rendersOnServer(): boolean {
	return (
		(import.meta as ImportMeta & { server?: boolean }).server ??
		typeof window === 'undefined'
	);
};

const SERVER_BUILD = (import.meta as ImportMeta & { server?: boolean }).server;

interface NuxtSSRModules {
	event?: { context: Record<string, unknown> };
	modules?: Set<string>;
	'~lazyHydratedModules'?: Set<string>;
}

const markEnginePreload = function markEnginePreload(
	nuxtApp: {
		ssrContext?: NuxtSSRModules;
		hook: (
			name: 'app:rendered',
			run: (rendered: { ssrContext?: NuxtSSRModules }) => void
		) => unknown;
	},
	deferred: boolean,
	engineKey: string
): void {
	const { ssrContext } = nuxtApp;
	if (!ssrContext) {
		return;
	}
	if (!deferred) {
		ssrContext.modules ??= new Set();
		ssrContext.modules.add(engineKey);
		return;
	}
	nuxtApp.hook('app:rendered', ({ ssrContext: rendered = ssrContext }) => {
		rendered['~lazyHydratedModules'] ??= new Set();
		const lazy = rendered['~lazyHydratedModules'];
		for (const id of rendered.modules ?? []) {
			if (isDeferredBannerModule(id)) {
				lazy.add(id);
			}
		}
	});
};

/**
 * Whether a Nuxt server render can defer loading the policies session engine
 * chunk until after hydration / first user interaction.
 *
 * @internal
 */
export const canDeferSessionEngine = function canDeferSessionEngine(
	firstPaint: NuxtFirstPaint,
	config: Partial<RuntimeConsentConfig>
): boolean {
	if (firstPaint.payload.firstLayer !== 'choice') {
		return false;
	}
	if (
		config.consentSource ||
		(config.networkBlocker && config.networkBlocker.enabled !== false) ||
		config.clearOnRevocation ||
		config.gpp ||
		config.experiment ||
		(config.iab &&
			(typeof config.iab !== 'object' || config.iab.enabled !== false)) ||
		firstPaint.init.policy.adapters.some((a) => a.kind === 'iab-tcf')
	) {
		return false;
	}
	if (config.scripts?.length) {
		const openSet = new Set<string>(firstPaint.payload.open);
		const serverStart = config.scriptLoader?.serverStart !== false;
		const needsEngineForScript = config.scripts.some((script) => {
			const purpose = script.purpose ?? script.category;
			const key =
				script.operation ??
				(script.service
					? `service:${script.service}`
					: purpose
						? `purpose:${purpose}`
						: undefined);
			const isOpen =
				script.alwaysLoad === true || (key !== undefined && openSet.has(key));
			return isOpen && !(serverStart && script.serverStart && script.src);
		});
		if (needsEngineForScript) {
			return false;
		}
	}
	return true;
};

// oxlint-disable-next-line complexity -- One plugin: config, server first-paint resolution, and deferred or eager client start.
export default defineNuxtPlugin(async (nuxtApp) => {
	const appConfig = useAppConfig();
	const runtimeConfig = useRuntimeConfig();
	const config = computed(() => {
		const merged = defu(
			appConfig.inth,
			runtimeConfig.public.inth
		) as Partial<RuntimeConsentConfig>;
		if (
			appConfig.inth?.colorScheme === null ||
			(merged.colorScheme as string | null | undefined) === ''
		) {
			merged.colorScheme = null;
		}
		return merged;
	});
	const modeConfig = runtimeConfig.public.inth as NuxtConsentModeConfig;
	const mode = readNuxtMode(modeConfig);
	const routePrefix = readNuxtRoutePrefix(modeConfig);
	const serverResolves = resolvesOnServer(mode);

	const tokensCSS = shallowRef<string>();
	const renderTokens = async (): Promise<void> => {
		const { generateTokensCSS } = await import('./theme-tokens.model');
		const { colorScheme, theme, tokens } = config.value;
		tokensCSS.value = generateTokensCSS(tokens, { colorScheme, theme });
	};
	useHead(
		computed(() => {
			const { colorScheme, nonce } = config.value;
			const styles: Record<string, string>[] = [];
			if (tokensCSS.value !== undefined) {
				const style: Record<string, string> = {
					id: TOKENS_STYLE_ID,
					innerHTML: tokensCSS.value,
					key: TOKENS_STYLE_ID,
				};
				if (nonce) {
					style.nonce = nonce;
				}
				styles.push(style);
			}
			const script: { innerHTML: string; key: string; nonce?: string }[] = [];
			const scriptSource = buildColorSchemeScript(colorScheme);
			if (scriptSource) {
				const tag: (typeof script)[number] = {
					innerHTML: scriptSource,
					key: COLOR_SCHEME_SCRIPT_KEY,
				};
				if (nonce) {
					tag.nonce = nonce;
				}
				script.push(tag);
			}
			return { script, style: styles };
		})
	);

	const releaseColorScheme =
		typeof window === 'undefined'
			? () => undefined
			: setupColorScheme(config.value.colorScheme);

	const sharedRender = useNuxtState('inth:shared-render', () =>
		isSharedNuxtRender({
			eventContext:
				typeof window === 'undefined' ? useRequestEvent()?.context : undefined,
			prerenderedAt: nuxtApp.payload.prerenderedAt,
		})
	);
	const shared = sharedRender.value;
	const requestHeaders = useNuxtState(
		'inth:request-headers',
		(): Record<string, string> =>
			shared
				? {}
				: pickAllowedInitHeaders(useRequestHeaders([...INIT_HEADER_NAMES]))
	);
	const headers = requestHeaders.value;
	const onServer = rendersOnServer();
	const resolvesThisRequest = !(config.value.consentSource || shared);

	const firstPaintState = useNuxtState<NuxtFirstPaint | undefined>(
		'inth:first-paint',
		() => undefined
	);
	const boot = useNuxtState<NuxtConsentBoot | undefined>(
		'inth:boot',
		() => undefined
	);

	const request: NuxtConsentRequest | undefined =
		SERVER_BUILD !== false && onServer && resolvesThisRequest
			? {
					event: useRequestEvent(),
					headers: useRequestHeaders(),
					url: useRequestURL(),
				}
			: undefined;

	if (SERVER_BUILD !== false && request && serverResolves) {
		const { resolveNuxtConsent } = await import('./resolve-nuxt-consent');
		const serverProjectUrl = (
			runtimeConfig as { inth?: { projectUrl?: string } }
		).inth?.projectUrl;
		const paint = await resolveNuxtConsent(
			{
				...config.value,
				mode,
				projectUrl:
					serverProjectUrl ||
					(config.value as { projectUrl?: string }).projectUrl,
				routePrefix: routePrefix ?? false,
			},
			request
		);
		if (paint) {
			firstPaintState.value = markRaw(paint);
			const startHead = await serverScriptStartHead(config.value, paint);
			if (startHead) {
				nuxtApp.runWithContext(() => useHead(startHead));
			}
		}
	}

	const firstPaint = firstPaintState.value
		? toRaw(firstPaintState.value)
		: undefined;

	nuxtApp.vueApp.provide(consentConfigKey, config);

	const onIABUnavailable = (error: Error) => {
		console.error(error);
		void nuxtApp.runWithContext(() => showError(error));
	};
	const engineInput = (): NuxtEngineInput => ({
		config: config.value as RuntimeConsentConfig,
		firstPaint,
		headers,
		mode,
		onIABUnavailable,
		routePrefix,
	});

	let context: VueConsentKernelContext;
	if (SERVER_BUILD !== false && onServer) {
		await renderTokens();
		const { createNuxtEngineContext } = await import('./deferred/engine');
		context = await createNuxtEngineContext(engineInput());
		const { DEFERRED_ENGINE_MANIFEST_KEY } =
			await import('./deferred/deferred-boot.model');
		if (
			request &&
			firstPaint &&
			canDeferSessionEngine(firstPaint, config.value)
		) {
			boot.value = markRaw({ firstPaint });
		}
		markEnginePreload(
			nuxtApp as unknown as Parameters<typeof markEnginePreload>[0],
			Boolean(boot.value),
			DEFERRED_ENGINE_MANIFEST_KEY
		);
		const event = (nuxtApp.ssrContext as NuxtSSRModules | undefined)?.event;
		if (
			event &&
			request &&
			firstPaint &&
			firstPaint.payload.firstLayer === 'none'
		) {
			const { QUIET_BANNER_CONTEXT_KEY } =
				await import('./server/banner-preload-priority.model');
			event.context[QUIET_BANNER_CONTEXT_KEY] = true;
		}
	} else {
		if (!nuxtApp.payload.serverRendered) {
			await renderTokens();
		}
		const bootState = boot.value ? toRaw(boot.value) : undefined;
		if (bootState && nuxtApp.payload.serverRendered) {
			context = createDeferredContext({
				config: () => config.value as RuntimeConsentConfig,
				firstPaint: toRaw(bootState.firstPaint),
				loadEngine: async () => {
					const [createNuxtEngineContext] = await Promise.all([
						loadEngineChunk(),
						loadConsentBanner(),
					]);
					return () => createNuxtEngineContext(engineInput());
				},
			});
		} else {
			const createNuxtEngineContext = await loadEngineChunk();
			context = await createNuxtEngineContext(engineInput());
		}
	}
	provideVueConsentContext(nuxtApp.vueApp, context);

	let requiredLinksRegion: HTMLElement | undefined;
	let stopPlacingLinks: (() => void) | undefined;

	const mountRequiredLinks = () => {
		if (typeof document === 'undefined' || requiredLinksRegion) {
			return;
		}
		const element = document.createElement('div');
		requiredLinksRegion = element;
		const links = h(SessionRequiredLinks, {
			nonce: config.value.nonce,
			surface: context.sessionSurface,
		});
		links.appContext = nuxtApp.vueApp._context;
		render(links, element);
		stopPlacingLinks = watch(
			context.promptPending,
			(pending) => {
				if (!pending) {
					stopPlacingLinks?.();
					if (!element.isConnected) {
						document.body.append(element);
					}
				}
			},
			{ flush: 'sync', immediate: true }
		);
		if (element.isConnected) {
			stopPlacingLinks();
		}
	};

	if (typeof window !== 'undefined') {
		if (nuxtApp.payload.serverRendered || !serverResolves) {
			nuxtApp.hook('app:mounted', () => {
				context.start();
				mountRequiredLinks();
			});
		} else {
			context.start();
			nuxtApp.hook('app:mounted', () => mountRequiredLinks());
		}
		watch(config, (next) => {
			context.update(next as RuntimeConsentConfig);
			void renderTokens();
		});
	}
	nuxtApp.vueApp.onUnmount(() => {
		stopPlacingLinks?.();
		if (requiredLinksRegion) {
			render(null, requiredLinksRegion);
			requiredLinksRegion.remove();
			requiredLinksRegion = undefined;
		}
		context.dispose();
		releaseColorScheme();
	});
});
