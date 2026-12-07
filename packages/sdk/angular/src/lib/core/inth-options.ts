import { InjectionToken } from '@angular/core';
import type { IABConfig, LegalLinks } from '@inth/sdk/engine';
import type { CreateIABOptions } from '@inth/sdk/iab';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
	RuntimeContract,
	RuntimeGPPOptions,
	RuntimeNetworkBlockerOptions,
	RuntimePersistenceOptions,
	RuntimeScriptLoaderOptions,
} from '@inth/sdk/runtime';
import type { Theme, UIOptions } from '@inth/sdk/ui/theme';

import { isIABConfigured, lazyCreateIAB, loadGPP } from './lazy-create-iab';
import { resolveSessionContract } from './session-contract';
import type { AngularTestingMode, InthMode } from './session-contract';
import type { ServerHandoff } from './session-first-paint';
import type { DialogPreload } from './warm-dialog';

/** IAB options the provider accepts, or `false` to leave IAB unmounted. */
export type ProviderIABOptions =
	| (Partial<Omit<CreateIABOptions, 'kernel' | 'gvl'>> &
			Partial<Pick<IABConfig, 'enabled' | 'cmpId' | 'cmpVersion' | 'vendors'>> &
			Partial<Pick<CreateIABOptions, 'gvl'>>)
	| false;

/** Options for the script-loader module. The runtime's own contract. */
export type ScriptLoaderOptions = RuntimeScriptLoaderOptions;

/** Options for the network-blocker module. The runtime's own contract. */
export type NetworkBlockerOptions = RuntimeNetworkBlockerOptions;

/** Options for the persistence module. The runtime's own contract. */
export type PersistenceOptions = RuntimePersistenceOptions;

/** Public policy lifecycle callbacks. */
export type InthCallbacks = NonNullable<ConsentRuntimeOptions['callbacks']>;

/**
 * Options for {@link provideInth}, besides `mode` and `runtime`.
 *
 * Everything not declared here is the framework-agnostic
 * `ConsentRuntimeOptions` contract from `@inth/sdk/runtime`, forwarded
 * untouched to the policies session runtime. `createIAB` and `loadGPP` are
 * supplied by this package and `pkg` is fixed to `'@inth/angular'`.
 *
 * `prefetch` and `userConsent` are removed on the policies session: use
 * `provideInthServer()` / `resolveFirstPaint()` for server first paint, and
 * `user: { externalId, identityToken }` with `readVerifiedState()` for
 * signed-in visitors.
 */
export interface InthSharedOptions
	extends
		Omit<
			ConsentRuntimeOptions,
			| 'projectUrl'
			| 'createIAB'
			| 'gpp'
			| 'iab'
			| 'loadGPP'
			| 'mode'
			| 'pkg'
			| 'prefetch'
			| 'userConsent'
		>,
		Pick<
			UIOptions,
			| 'colorScheme'
			| 'disableAnimation'
			| 'noStyle'
			| 'scrollLock'
			| 'trapFocus'
		> {
	/** IAB TCF configuration. Pass `false` to disable the TCF addon. */
	iab?: ProviderIABOptions;
	/**
	 * IAB Global Privacy Platform (GPP 1.1). Installs `window.__gpp` once
	 * the runtime starts and keeps the GPP string in step with the visitor's
	 * choices. `true` or `{}` uses the defaults; omitted or `false` leaves
	 * GPP off. Loads `createSessionGPP` lazily from `@inth/sdk/iab/gpp`.
	 *
	 * @default undefined
	 */
	gpp?: RuntimeGPPOptions | boolean;
	/**
	 * The consent tools for AI agents over WebMCP: an agent reads the
	 * consent and answers it in one call. Agents may refuse, withdraw and
	 * opt out, recorded as theirs; anything that switches consent on opens
	 * the settings for the visitor to confirm. On by default: in a browser
	 * that offers WebMCP the tools register ahead of the consent engine,
	 * which stays deferred until their first call; elsewhere nothing loads.
	 * `false` turns them off.
	 */
	webMCP?: ConsentRuntimeOptions['webMCP'];
	/** Links rendered in the banner and preference-center footers. */
	legalLinks?: LegalLinks;
	/**
	 * When the consent dialog starts loading before its first open.
	 * `'idle'` loads it in browser idle time after the page's load event
	 * while a control that opens it is rendered, and on hover or focus of
	 * that control. `'intent'` loads it on hover or focus only.
	 *
	 * @default 'idle'
	 */
	preloadDialog?: DialogPreload;
	/**
	 * Whether the stock surfaces add their own stylesheets.
	 *
	 * Set `false` when the app imports `@inth/angular/styles.css` itself.
	 *
	 * @default true
	 */
	styles?: boolean;
	/**
	 * CSP nonce for the `<style>` elements the surfaces add. Defaults to
	 * Angular's `CSP_NONCE` token when the app provides one.
	 */
	nonce?: string;
	/**
	 * Slot styles and consent-action variants. Put `generateThemeCSS(theme)`
	 * from `@inth/sdk/ui/theme` in a stylesheet or a `<style id="inth-theme">`.
	 */
	theme?: Theme;
}

/**
 * Options for {@link provideInth} when it creates and owns the session runtime.
 *
 * @example
 * ```ts
 * import { provideInth } from '@inth/angular';
 *
 * export const appConfig: ApplicationConfig = {
 *   providers: [provideInth({ projectUrl: '/api/inth' })],
 * };
 * ```
 */
export interface InthOptions extends InthSharedOptions {
	/**
	 * Backend URL, relative (`/api/inth`) or absolute: your Inth project
	 * URL. Required unless `mode` is `testing()`, `contract` carries its own
	 * backend, `consentSource` is set, or `enabled` is `false`. Read once.
	 */
	projectUrl?: string;
	/**
	 * How the visitor's policy is resolved. Read once.
	 *
	 * - Omitted or `hosted()`: the policies session asks `${projectUrl}/v1/consent/init`.
	 * - `manifest()` from `@inth/angular`: reads schema-3 `/v1/consent/manifest`
	 *   and `/v1/consent/wording` with fallback to `/v1/consent/init`.
	 * - `testing()` from `@inth/angular/testing`: resolves default policies in
	 *   memory with no backend, for tests. Throws in production builds.
	 */
	mode?: InthMode;
	/** Not allowed together with these; see {@link InthRuntimeOptions}. */
	runtime?: undefined;
}

/**
 * Options for {@link provideInth} with a runtime created elsewhere, such as
 * one shared between applications on the page with `createConsentRuntime()`.
 * Its owner configures, starts and disposes it; the provider only renders it.
 */
export interface InthRuntimeOptions extends InthSharedOptions {
	/** The runtime to render. Its owner starts and disposes it. */
	runtime: ConsentRuntime;
	/** The external runtime brings its own transport. */
	projectUrl?: undefined;
	mode?: undefined;
}

/**
 * Either way of configuring {@link provideInth}. The first needs
 * `projectUrl` unless `mode` is `testing()`, `contract` brings its own
 * backend, `consentSource` is set, or `enabled` is `false`.
 */
export type InthProviderOptions =
	| (InthOptions &
			(
				| { projectUrl: string }
				| { mode: AngularTestingMode }
				| { mode: { projectUrl: string } }
				| { enabled: false }
				| { consentSource: NonNullable<InthSharedOptions['consentSource']> }
				| { contract: RuntimeContract & { readonly hasOwnBackend: true } }
			))
	| InthRuntimeOptions;

/**
 * The options handed to `provideInth()`, as given.
 *
 * Inject {@link ConsentManager} and read `options()` for the live value,
 * which `updateOptions()` changes.
 */
export const INTH_OPTIONS = new InjectionToken<InthProviderOptions>(
	'INTH_OPTIONS'
);

/** Options without the runtime, as `ConsentManager.options()` holds them. */
export type InthResolvedOptions = Omit<InthSharedOptions, never> & {
	projectUrl?: string;
	mode?: InthMode;
};

/**
 * The options the provider hands the session runtime: its own, with the
 * resolved policies `contract`, lazy IAB and GPP loaders, and package name.
 *
 * @internal
 */
export const runtimeOptionsFor = function runtimeOptionsFor(
	options: InthResolvedOptions,
	handoff: ServerHandoff = {}
): ConsentRuntimeOptions {
	const persistenceOff = options.persistence === false;
	const storageKey =
		typeof options.persistence === 'object'
			? (options.persistence.storageConfig?.storageKey ??
				options.storageConfig?.storageKey)
			: options.storageConfig?.storageKey;
	const { contract, projectUrl } = resolveSessionContract({
		consentSource: options.consentSource,
		contract: options.contract,
		enabled: options.enabled,
		iab: isIABConfigured(options.iab),
		mode: options.mode,
		overrides: options.overrides,
		persistence: persistenceOff ? false : options.persistence,
		pkg: '@inth/angular',
		projectUrl: options.projectUrl,
		serverEnvelope: handoff.serverEnvelope,
		serverInit: handoff.serverInit,
		storageKey,
	});
	const { mode: _mode, ...rest } = options;
	return {
		...rest,
		contract,
		createIAB: isIABConfigured(options.iab) ? lazyCreateIAB : undefined,
		loadGPP,
		pkg: '@inth/angular',
		projectUrl,
	};
};
