import type { ConsentConfig } from '@inth/vue/runtime/config.js';
import type {
	RuntimeConsentConfig,
	UseNetworkBlockerOptions,
} from '@inth/vue/runtime/vue-consent-kernel-context.model.js';

import type { NuxtConsentModeConfig } from './runtime/nuxt-mode';

/** The Nuxt module's configuration under the `inth` key. */
export interface InthNuxtConfig
	extends
		Omit<
			ConsentConfig,
			'callbacks' | 'consentSource' | 'onIdentityTokenExpired'
		>,
		NuxtConsentModeConfig,
		Pick<
			RuntimeConsentConfig,
			| 'enabled'
			| 'gpp'
			| 'iframeBlocker'
			| 'nonce'
			| 'scriptLoader'
			| 'storageConfig'
			| 'webMCP'
		> {
	/**
	 * Block `fetch` and XHR requests that match these rules until the
	 * visitor's consent allows them. Omitted or `false` disables it.
	 *
	 * Module options reach the browser through `runtimeConfig.public` as
	 * JSON, so the `onRequestBlocked` callback is not accepted here. Set it
	 * under `inth.networkBlocker` in `app.config.ts` instead.
	 */
	networkBlocker?: Omit<UseNetworkBlockerOptions, 'onRequestBlocked'> | false;
}

/** Module-only options. They stay out of runtime config. */
export interface ConsentModuleOptions {
	/**
	 * What a failed build-time schema-3 manifest download does in `manifest()`
	 * mode. `'runtime'` (the default) logs a warning, and the server reads the
	 * manifest at runtime instead. `'fail'` stops `nuxt build` and `nuxt dev`.
	 * The `INTH_ON_BUILD_ERROR` environment variable overrides this option.
	 */
	onBuildError?: 'fail' | 'runtime';
	/**
	 * Add an Inth tab to Nuxt DevTools in development.
	 * @default true
	 */
	devtools?: boolean;
}

export type ModuleOptions = Partial<InthNuxtConfig> & ConsentModuleOptions;

/**
 * The `inth` key of `app.config.ts`, merged over the module options when
 * the app starts. App config is bundled with the app instead of passing
 * through JSON, so it also accepts functions such as `callbacks`,
 * `onIdentityTokenExpired`, `contract`, and `networkBlocker.onRequestBlocked`.
 */
export interface InthNuxtAppConfig
	extends
		Omit<InthNuxtConfig, 'mode' | 'networkBlocker' | 'routePrefix'>,
		Pick<
			RuntimeConsentConfig,
			'callbacks' | 'consentSource' | 'contract' | 'onIdentityTokenExpired'
		> {
	/**
	 * Block `fetch` and XHR requests that match these rules until the
	 * visitor's consent allows them. Omitted or `false` disables it.
	 */
	networkBlocker?: UseNetworkBlockerOptions | false;
}
