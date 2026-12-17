import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { loadConsentBanner } from '@inth/vue/runtime/components/lazy-prompt.js';
import type { NuxtFirstPaint } from '@inth/vue/runtime/first-paint-snapshot.model.js';
import {
	INIT_HEADER_NAMES,
	pickAllowedInitHeaders,
} from '@inth/vue/runtime/init-headers.model.js';
import { provideVueConsentContext } from '@inth/vue/runtime/provide-vue-consent-context.js';
import { mountSessionStyle } from '@inth/vue/runtime/session-style.js';
import { TOKENS_STYLE_ID } from '@inth/vue/runtime/tokens-style-id.js';
import { consentConfigKey } from '@inth/vue/runtime/utils/consent-symbols.model.js';
import type {
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from '@inth/vue/runtime/vue-consent-kernel-context.model.js';
import { computed, markRaw, shallowRef, toRaw, watch } from 'vue';

import {
	defineNuxtPlugin,
	showError,
	useAppConfig,
	useHead,
	useRequestEvent,
	useRequestFetch,
	useRequestHeaders,
	useRequestURL,
	useRuntimeConfig,
	useState as useNuxtState,
} from '#imports';

import { COLOR_SCHEME_SCRIPT_KEY } from './color-scheme-script-key';
import { createDeferredContext } from './deferred/create-deferred-context';
import type { NuxtEngineInput } from './deferred/engine';
import { isDeferredBannerModule } from './deferred/is-deferred-banner-module';
import { isSharedNuxtRender } from './is-shared-nuxt-render';
import {
	readNuxtMode,
	readNuxtRoutePrefix,
	resolvesOnServer,
} from './nuxt-mode';
import type { NuxtConsentModeConfig } from './nuxt-mode';
import type { NuxtConsentRequest } from './resolve-nuxt-consent';

export { withClientData } from './with-client-data';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	Object.getPrototypeOf(value) === Object.prototype;

const mergeConfigObjects = (
	override: unknown,
	defaults: unknown
): Record<string, unknown> => {
	const base = isPlainObject(defaults) ? defaults : {};
	const next = isPlainObject(override) ? override : {};
	const result: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(next)) {
		if (value === undefined) {
			continue;
		}
		const fallback = result[key];
		if (Array.isArray(value) && Array.isArray(fallback)) {
			result[key] = [...value, ...fallback];
			continue;
		}
		result[key] =
			isPlainObject(value) && isPlainObject(fallback)
				? mergeConfigObjects(value, fallback)
				: value;
	}
	return result;
};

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
	if (
		!(config.scripts?.length || config.remoteScripts === true) ||
		firstPaint.payload.firstLayer !== 'none'
	) {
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
				initialScriptRegistry: firstPaint.init.scriptRegistry as NonNullable<
					Parameters<typeof serverScriptStart>[0]['prefetch']
				>['initialScriptRegistry'],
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
 * Server-side deferral helper is loaded lazily on the server alongside
 * `DEFERRED_ENGINE_MANIFEST_KEY` so client bundles skip it.
 */

// oxlint-disable-next-line complexity -- One plugin: config, server first-paint resolution, and deferred or eager client start.
export default defineNuxtPlugin(async (nuxtApp) => {
	const appConfig = useAppConfig();
	const runtimeConfig = useRuntimeConfig();
	const config = computed(() => {
		const merged = mergeConfigObjects(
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
	const policyAppearanceCSS = shallowRef<string>('');
	const colorSchemeScript = shallowRef<string>('');
	const renderTokens = async (): Promise<void> => {
		const { generateTokensCSS } =
			await import('@inth/vue/runtime/theme-tokens.model.js');
		const { colorScheme, theme, tokens } = config.value;
		tokensCSS.value = generateTokensCSS(tokens, { colorScheme, theme });
	};
	const renderPolicyAppearance = async (appearance: unknown): Promise<void> => {
		if (!appearance) {
			policyAppearanceCSS.value = '';
			return;
		}
		const { generatePolicyAppearanceCSS } = await import('@inth/sdk/ui/theme');
		policyAppearanceCSS.value = generatePolicyAppearanceCSS(
			appearance as Parameters<typeof generatePolicyAppearanceCSS>[0],
			config.value.colorScheme
		);
	};
	useHead(
		computed(() => {
			const { nonce } = config.value;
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
			if (policyAppearanceCSS.value) {
				const style: Record<string, string> = {
					id: 'inth-policy-appearance',
					innerHTML: policyAppearanceCSS.value,
					key: 'inth-policy-appearance',
				};
				if (nonce) {
					style.nonce = nonce;
				}
				styles.push(style);
			}
			const script: { innerHTML: string; key: string; nonce?: string }[] = [];
			if (colorSchemeScript.value) {
				const tag: (typeof script)[number] = {
					innerHTML: colorSchemeScript.value,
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

	let active = true;
	let releaseColorScheme: () => void = () => undefined;
	let colorSchemeStarted = false;
	const startColorScheme = async (): Promise<void> => {
		if (
			colorSchemeStarted ||
			typeof window === 'undefined' ||
			config.value.colorScheme === null
		) {
			return;
		}
		colorSchemeStarted = true;
		const { setupColorScheme } =
			await import('@inth/sdk/ui/utils/color-scheme');
		if (active) {
			releaseColorScheme = setupColorScheme(config.value.colorScheme);
		}
	};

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
	const boot = useNuxtState<boolean>('inth:boot', () => false);

	const request: NuxtConsentRequest | undefined =
		SERVER_BUILD !== false && onServer && resolvesThisRequest
			? {
					event: useRequestEvent(),
					fetch: (useRequestFetch() as { native?: unknown }).native,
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
		await Promise.all([
			renderTokens(),
			renderPolicyAppearance(firstPaint?.init.policy.presentation.appearance),
			(async () => {
				const { buildColorSchemeScript } =
					await import('@inth/sdk/ui/utils/color-scheme');
				colorSchemeScript.value =
					buildColorSchemeScript(config.value.colorScheme) ?? '';
			})(),
		]);
		const { createNuxtEngineContext } = await import('./deferred/engine');
		context = await createNuxtEngineContext(engineInput());
		const { canDeferSessionEngine, DEFERRED_ENGINE_MANIFEST_KEY } =
			await import('./deferred/deferred-boot.model');
		if (
			request &&
			firstPaint &&
			canDeferSessionEngine(firstPaint, config.value)
		) {
			boot.value = true;
		}
		markEnginePreload(
			nuxtApp as unknown as Parameters<typeof markEnginePreload>[0],
			boot.value,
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
			await Promise.all([renderTokens(), startColorScheme()]);
		}
		if (boot.value && firstPaint && nuxtApp.payload.serverRendered) {
			context = createDeferredContext({
				config: () => config.value as RuntimeConsentConfig,
				firstPaint,
				loadEngine: async () => {
					void startColorScheme();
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

	let removeSessionStyle: (() => void) | undefined;
	const ensureSessionStyle = () => {
		if (!removeSessionStyle) {
			removeSessionStyle = mountSessionStyle(config.value.nonce);
		}
	};

	const deferred = Boolean(
		boot.value && firstPaint && nuxtApp.payload.serverRendered
	);
	if (typeof window !== 'undefined') {
		if (nuxtApp.payload.serverRendered || !serverResolves) {
			nuxtApp.hook('app:mounted', () => {
				context.start();
				ensureSessionStyle();
				if (!deferred) {
					void startColorScheme();
				}
			});
		} else {
			context.start();
			nuxtApp.hook('app:mounted', () => {
				ensureSessionStyle();
				void startColorScheme();
			});
		}
		watch(config, (next) => {
			context.update(next as RuntimeConsentConfig);
			void renderTokens();
			void renderPolicyAppearance(context.sessionSurface.value?.appearance);
		});
		watch(
			() => context.sessionSurface.value?.appearance,
			(appearance) => {
				void renderPolicyAppearance(appearance);
			},
			{ immediate: !nuxtApp.payload.serverRendered }
		);
	}
	nuxtApp.vueApp.onUnmount(() => {
		active = false;
		removeSessionStyle?.();
		removeSessionStyle = undefined;
		context.dispose();
		releaseColorScheme();
	});
});
