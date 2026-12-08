// oxlint-disable oxc/no-barrel-file -- Public framework entry point intentionally re-exports the supported API.
import type { App, Plugin } from 'vue';

import { installPlugin } from './runtime/install-plugin';
import type { InthVuePluginOptions } from './runtime/install-plugin';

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
export { policies, type PoliciesOptions } from '@inth/sdk/session';
export { defineTheme, type Theme } from '@inth/sdk/ui/theme';
export * from './runtime/components/index';
export * from './runtime/composables';
export type {
	ConsentConfig,
	ConsentConfig as VueConsentConfig,
} from './runtime/config';
export type {
	InthVuePluginConfig,
	InthVuePluginOptions,
} from './runtime/install-plugin';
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
		installPlugin(app, options);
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
