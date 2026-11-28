import type { HostedMode } from '@inth/sdk/modes';
import type { ConsentRuntime } from '@inth/sdk/runtime';
import {
	generatePolicyAppearanceCSS,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
} from '@inth/sdk/ui/theme';
import { setupColorScheme } from '@inth/sdk/ui/utils/color-scheme';
// oxlint-disable oxc/no-barrel-file -- Public framework entry point intentionally re-exports the supported API.
import { getCurrentInstance, h, render, watch } from 'vue';
import type { App, Plugin } from 'vue';

import { consentConfigKey } from './runtime/composables/config';
import { createVueConsentKernelContext } from './runtime/create-vue-consent-kernel-context';
import type { VueConsentMode } from './runtime/modes.model';
import { mountTokensStyle } from './runtime/mount-tokens-style';
import { provideVueConsentContext } from './runtime/provide-vue-consent-context';
import { SessionRequiredLinks } from './runtime/session-parts';
import type { RuntimeConsentConfig } from './runtime/vue-consent-kernel-context.model';
import type { ConsentTesting } from './testing';

export type {
	AllConsentNames,
	BannerEdge,
	CardPosition,
	ClearOnRevocationConfig,
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentPresentation,
	DrawerSide,
	PreferencesPresentation,
	PromptPresentation,
	ResolvedConsentLayout,
	ResolvedConsentPresentation,
} from '@inth/sdk/engine';
export type * from '@inth/sdk/schema/config';
export { policyPacks, type PolicyPacksOptions } from '@inth/sdk/session';
export { defineTheme, type Theme } from '@inth/sdk/ui/theme';
export * from './runtime/components/index';
export * from './runtime/composables';
export type {
	ConsentConfig,
	ConsentConfig as VueConsentConfig,
} from './runtime/config';
export type {
	RuntimeConsentConfig,
	UseNetworkBlockerOptions,
} from './runtime/vue-consent-kernel-context.model';
export type {
	SessionSurface,
	VueConsentSession,
} from './runtime/session-surface';
export {
	manifest,
	type ManifestModeOptions,
	type VueConsentMode,
	type VueManifestMode,
} from './runtime/modes.model';
export type { ConsentTesting } from './testing';
export { hosted, type HostedMode } from '@inth/sdk/modes';
export {
	generateTokensCSS,
	type TokensCSSOptions,
} from './runtime/theme-tokens.model';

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

/**
 * The Inth Vue plugin. One policies session runtime per app, shared with
 * every component through `provide`/`inject`; it starts once the root mounts
 * and mounts the persistent links required by the active policy.
 *
 * @example
 * ```ts
 * import { inth } from '@inth/vue';
 * import { createApp } from 'vue';
 *
 * createApp(App).use(inth, { projectUrl: '/api/inth' }).mount('#app');
 * ```
 */
export const inth: Plugin<[InthVuePluginOptions]> = {
	install(app: App, options: InthVuePluginOptions) {
		app.provide(consentConfigKey, options);

		const { projectUrl, mode, runtime, ...rest } = options;
		const config = rest as RuntimeConsentConfig;
		const context = createVueConsentKernelContext({
			config,
			mode: runtime ? undefined : mode,
			projectUrl: runtime ? undefined : projectUrl,
			runtime,
		});
		provideVueConsentContext(app, context);

		const removeTokensStyle = runtime
			? () => undefined
			: mountTokensStyle(config);
		const releaseColorScheme = runtime
			? () => undefined
			: setupColorScheme(config.colorScheme);
		const stopPolicyAppearance =
			typeof document === 'undefined' || config.noStyle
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

		app.mixin({
			mounted() {
				if (getCurrentInstance()?.parent === null) {
					context.start();
					if (typeof document !== 'undefined' && !requiredLinksRegion) {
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
					}
				}
			},
		});

		if (typeof app.onUnmount === 'function') {
			app.onUnmount(() => {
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
			});
		}
	},
};

// Engine types the guides use; the helpers are in the `engine` entry.
export type {
	CategoryDecision,
	ExperimentArmName,
	ExperimentAssignment,
	OptOutLock,
	OptOutReceiptScope,
	OptOutReceiptSource,
	OptOutRight,
	OptOutState,
	OptOutVia,
	ResolvedVendor,
	Script,
	ScriptCallbackInfo,
	TCData,
	TCDataOutsideTCF,
	Vendor,
} from '@inth/sdk/engine';
