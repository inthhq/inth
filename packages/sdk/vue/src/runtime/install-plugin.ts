import type { HostedMode } from '@inth/sdk/modes';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import type { PendingStaticTap } from '@inth/sdk/runtime/deferred-boot';
import {
	generatePolicyAppearanceCSS,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
} from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
import { replayStaticBannerTap } from '@inth/sdk/ui/utils/static-banner-replay';
import { getCurrentInstance, watch } from 'vue';
import type { App } from 'vue';

import type { ConsentTesting } from '../testing';
import { consentConfigKey } from './composables/config';
import { createVueConsentKernelContext } from './create-vue-consent-kernel-context';
import type { VueConsentMode } from './modes.model';
import { mountTokensStyle } from './mount-tokens-style';
import { provideVueConsentContext } from './provide-vue-consent-context';
import { mountSessionStyle } from './session-parts';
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
	cleanup: () => void;
}

/**
 * Builds the live policies session context, theme styles, and policy appearance
 * watcher for a Vue app.
 *
 * @param holdScriptLoader - Holds the script loader until it settles; see
 * `VueConsentContextOptions.holdScriptLoader`.
 * @internal
 */
export const createVuePluginEngine = function createVuePluginEngine(
	_app: App,
	options: InthVuePluginOptions,
	deferredScripts?: ReadonlyMap<symbol, readonly Script[]>,
	holdScriptLoader?: PromiseLike<unknown>
): MountedVuePluginEngine {
	const { projectUrl, mode, runtime, ...rest } = options;
	const config = rest as RuntimeConsentConfig;
	const context = createVueConsentKernelContext({
		config,
		holdScriptLoader,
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
	const removeSessionStyle = mountSessionStyle(config.nonce);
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

	const cleanup = (): void => {
		context.dispose();
		stopPolicyAppearance();
		if (typeof document !== 'undefined') {
			removePolicyAppearanceStyle(document);
		}
		removeSessionStyle();
		removeTokensStyle();
		releaseColorScheme();
	};

	return { cleanup, context, handovers };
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
export const replayDecisiveEarlyTap = function replayDecisiveEarlyTap(
	context: VueConsentKernelContext,
	pending: PendingStaticTap | undefined
): boolean | Promise<boolean> {
	const controller = context.sessionSurface.value?.controller;
	return controller
		? replayStaticBannerTap(context.kernel, controller, pending)
		: false;
};
