import type { HostedMode } from '@inth/sdk/modes';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	clearPendingStaticTap,
	pendingStaticTapMatchesScope,
	readPendingStaticTap,
} from '@inth/sdk/runtime/deferred-boot';
import { earlyTapQueue } from '@inth/sdk/runtime/page-globals';
import {
	generatePolicyAppearanceCSS,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
} from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
import { NO_SURFACE_HOST } from '@inth/sdk/ui/utils/surface-parts';
import { getCurrentInstance, h, render, watch } from 'vue';
import type { App } from 'vue';

import type { ConsentTesting } from '../testing';
import { consentConfigKey } from './composables/config';
import { createVueConsentKernelContext } from './create-vue-consent-kernel-context';
import type { VueConsentMode } from './modes.model';
import { mountTokensStyle } from './mount-tokens-style';
import { provideVueConsentContext } from './provide-vue-consent-context';
import { SessionRequiredLinks } from './session-parts';
import type {
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from './vue-consent-kernel-context.model';
import type { RegisteredScripts } from './with-registered-scripts';

/**
 * The consent config the {@link inth} plugin takes, without where the
 * policy comes from: the browser modules it starts on mount (`scripts`,
 * `networkBlocker`, `iframeBlocker`, `gpp`, `storageConfig`, `nonce`), the
 * UI options and callbacks.
 */
export type InthVuePluginConfig = Omit<
	Partial<RuntimeConsentConfig>,
	'projectUrl' | 'timeoutMs'
>;

/**
 * Options accepted by the {@link inth} plugin: a `projectUrl` / `mode`, or a
 * `runtime` the host owns, plus the {@link InthVuePluginConfig}.
 */
export type InthVuePluginOptions = InthVuePluginConfig &
	(
		| {
				/**
				 * Backend URL. Setting it is how the app talks to the hosted
				 * backend on the policies session. Defaults to the URL
				 * `consentManifest()` from `@inth/vue/vite` read from
				 * `VITE_INTH_PROJECT_URL`.
				 *
				 * @example
				 * ```ts
				 * app.use(inth, { projectUrl: '/api/inth' });
				 * ```
				 */
				projectUrl?: string;
				/**
				 * How the visitor's policy is resolved on the policies session.
				 *
				 * - Omitted, or `hosted()`: ask `${projectUrl}/v1/consent/init`.
				 * - `manifest()` from `@inth/vue`: resolve from the backend's
				 *   schema-3 consent manifest and `/v1/consent/wording`, falling
				 *   back to `/v1/consent/init` when unavailable.
				 * - `testing()` from `@inth/vue/testing`: resolve default policies
				 *   in memory with no backend, for tests. Throws in production
				 *   builds. To keep consent out of the way in an app's own tests
				 *   instead, set `enabled: false`.
				 */
				mode?: VueConsentMode | HostedMode | ConsentTesting;
				runtime?: undefined;
		  }
		| {
				projectUrl?: undefined;
				mode?: undefined;
				/**
				 * A policies session runtime this app should render instead of
				 * building its own kernel.
				 */
				runtime: ConsentRuntime;
		  }
	);

/** @internal */
export interface MountedVuePluginEngine {
	context: VueConsentKernelContext;
	handovers: Map<symbol, RegisteredScripts>;
	mountRequiredLinks: () => void;
	cleanup: () => void;
}

/**
 * Builds the live policies session context, theme styles, policy appearance
 * watcher, and persistent required links helper for a Vue app.
 *
 * @internal
 */
export const createVuePluginEngine = function createVuePluginEngine(
	app: App,
	options: InthVuePluginOptions,
	deferredScripts?: ReadonlyMap<symbol, readonly Script[]>
): MountedVuePluginEngine {
	const { projectUrl, mode, runtime, ...rest } = options;
	const config = rest as RuntimeConsentConfig;
	const context = createVueConsentKernelContext({
		config,
		mode: runtime ? undefined : mode,
		projectUrl: runtime ? undefined : projectUrl,
		runtime,
	});

	const handovers = new Map<symbol, RegisteredScripts>();
	if (deferredScripts) {
		for (const [token, scripts] of deferredScripts) {
			handovers.set(token, context.registerScripts(scripts));
		}
	}

	const removeTokensStyle = runtime
		? () => undefined
		: mountTokensStyle(config);
	const releaseColorScheme = runtime
		? () => undefined
		: setupColorScheme(config.colorScheme);
	const stopPolicyAppearance =
		typeof document === 'undefined'
			? () => undefined
			: watch(
					() => context.sessionSurface.value?.appearance,
					(appearance) => {
						syncPolicyAppearanceStyle(
							document,
							generatePolicyAppearanceCSS(appearance, config.colorScheme),
							config.nonce
						);
					},
					{ immediate: true }
				);

	let requiredLinksRegion: HTMLElement | undefined;
	let stopPlacingLinks: (() => void) | undefined;

	const mountRequiredLinks = (): void => {
		if (typeof document === 'undefined' || requiredLinksRegion) {
			return;
		}
		const element = document.createElement('div');
		requiredLinksRegion = element;
		const links = h(SessionRequiredLinks, {
			nonce: config.nonce,
			surface: context.sessionSurface,
		});
		links.appContext = app._context;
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

	const cleanup = (): void => {
		stopPlacingLinks?.();
		if (requiredLinksRegion) {
			render(null, requiredLinksRegion);
			requiredLinksRegion.remove();
			requiredLinksRegion = undefined;
		}
		context.dispose();
		stopPolicyAppearance();
		if (typeof document !== 'undefined') {
			removePolicyAppearanceStyle(document);
		}
		removeTokensStyle();
		releaseColorScheme();
	};

	return { cleanup, context, handovers, mountRequiredLinks };
};

/**
 * Synchronous plugin installation used outside static-banner SPA builds
 * (SSR, tests, `manifest()`, `staticBanner: false`, and apps without
 * `@inth/vue/vite`).
 *
 * @internal
 */
export const installPlugin = function installPlugin(
	app: App,
	options: InthVuePluginOptions
): void {
	app.provide(consentConfigKey, options);
	const engine = createVuePluginEngine(app, options);
	provideVueConsentContext(app, engine.context);

	app.mixin({
		mounted() {
			if (getCurrentInstance()?.parent === null) {
				engine.context.start();
				engine.mountRequiredLinks();
			}
		},
	});

	if (typeof app.onUnmount === 'function') {
		app.onUnmount(engine.cleanup);
	}
};

/**
 * Replays an accept/reject/dismiss tap recorded on the build-time static banner
 * immediately on the live surface controller without waiting for the prompt
 * component chunk to download and mount. Leaves `customize` taps queued for
 * `surface.vue` to open the in-place preferences panel.
 *
 * @returns `true` when a decisive tap was replayed.
 * @internal
 */
const clearPendingOncePersisted = (context: VueConsentKernelContext): void => {
	if (context.kernel.getSnapshot().explicitChoice !== null) {
		clearPendingStaticTap();
		return;
	}
	const stop = context.kernel.subscribe((next) => {
		if (next.explicitChoice !== null) {
			clearPendingStaticTap();
			stop();
		}
	});
};

export const replayDecisiveEarlyTap = function replayDecisiveEarlyTap(
	context: VueConsentKernelContext
): boolean {
	const controller = context.sessionSurface.value?.controller;
	const taps = earlyTapQueue()?.taps ?? [];
	const hasDecisive = taps.some((tap) => tap.action !== 'customize');
	if (controller && hasDecisive) {
		replayEarlyTaps(controller, NO_SURFACE_HOST);
		clearPendingOncePersisted(context);
		return true;
	}
	const pending = readPendingStaticTap();
	if (controller && pending) {
		const livePurposes = context.kernel.getSnapshot().session?.choicePurposes;
		if (!pendingStaticTapMatchesScope(pending, livePurposes)) {
			clearPendingStaticTap();
			return false;
		}
		controller.replayTap(
			{ action: pending.action, at: pending.at, prompt: pending.policy },
			NO_SURFACE_HOST
		);
		clearPendingOncePersisted(context);
		return true;
	}
	return false;
};
