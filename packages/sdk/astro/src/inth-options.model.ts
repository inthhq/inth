/**
 * Public option and locals types for `@inth/astro`.
 *
 * Everything the integration accepts must survive `JSON.stringify`: the
 * options are serialized once at build time into a virtual module that the
 * middleware, the `.astro` components and the injected client boot script
 * all import. Callbacks and other live values belong in the module named
 * by {@link InthAstroOptions.clientEntrypoint}.
 */

import type {
	AdditionalConsentConfig,
	AllConsentNames,
	ClearOnRevocationConfig,
	ConsentExperiment,
	ConsentPresentation,
	ConsentSnapshot,
	ExperimentAssignment,
	HasTarget,
	KernelIABState,
	KernelOverrides,
	LegacyCondition,
	LegalLinks,
	PublisherRestriction,
	Script,
	StorageConfig,
	Vendor,
} from '@inth/sdk/engine';
import type {
	ConsentRuntimeOptions,
	RuntimeGPPOptions,
	RuntimeNetworkBlockerOptions,
} from '@inth/sdk/runtime';
import type { GlobalVendorList } from '@inth/sdk/schema/types';
import type { V3Manifest, V3Wording } from '@inth/sdk/schema/v3';
import type { FirstPaintPayload } from '@inth/sdk/server';
import type { Theme } from '@inth/sdk/ui/theme';
import type { ControllerSession } from '@inth/sdk/ui/utils/envelope-controller';

import type { AstroFirstPaint } from './banner/first-paint-surface';
import type { AstroConsentMode } from './mode';

/**
 * The framework of the site's own islands that read consent.
 *
 * The banners render as `.astro` markup and unfold with no framework, so
 * this only sets the Vite handling that framework's Inth package needs.
 * Unset, the integration picks the one of `@astrojs/svelte`,
 * `@astrojs/react`, `@astrojs/vue` and `@astrojs/solid-js` the site
 * registers, else Svelte.
 */
export type InthUIAdapterName = 'svelte' | 'react' | 'vue' | 'solid';

/**
 * How the consent surfaces pick light or dark.
 *
 * Dark mode is the `inth-dark` class on `<html>`, not a
 * `prefers-color-scheme` block, so something has to set it. Unset follows
 * the page's colour scheme (theme classes/attributes, CSS `color-scheme`,
 * and painted background luminance). `'system'` follows `prefers-color-scheme`
 * and keeps following it; `'light'` and `'dark'` pin it. `'none'` leaves the
 * class to the site: Inth never adds or removes it, so a site with its own
 * theme switch toggles it itself.
 */
export type InthColorScheme = 'light' | 'dark' | 'system' | 'none';

/** How the integration registers its `pre`-order middleware. */
export interface InthMiddlewareOptions {
	/**
	 * Register `@inth/astro/middleware` at all.
	 *
	 * @default true
	 */
	enabled?: boolean;
	/**
	 * Extra path prefixes the middleware leaves alone.
	 *
	 * The integration's own routes under `routePrefix` are always skipped, so
	 * this is only for routes of your own that must not resolve consent —
	 * health checks, webhooks, anything that would otherwise pay for a
	 * decision it never renders.
	 *
	 * `Astro.locals.inth` is left unset on a skipped route.
	 *
	 * @example ['/api/webhooks', '/healthz']
	 */
	skip?: string[];
	/**
	 * Longest a server render waits for the visitor's policy, in
	 * milliseconds.
	 *
	 * When the budget runs out the page renders without server first paint:
	 * no banner in the HTML and closed gates. The browser then resolves the
	 * policies session on boot.
	 *
	 * `false` waits for the backend however long it takes.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
}

/** Options accepted by the `inth()` Astro integration. */
export interface InthAstroOptions {
	/**
	 * Your Inth project URL: the policies session reads `/v1/consent/init`
	 * (or `/v1/consent/manifest` and `/v1/consent/wording` in `manifest()`
	 * mode), `/v1/consent/state`, and writes `/v1/consent/commands` there.
	 * Required unless `mode` is `testing()`.
	 *
	 * Defaults to `PUBLIC_INTH_PROJECT_URL`, read from the environment or a
	 * `.env` file in the project root when `astro.config.mjs` loads.
	 */
	projectUrl?: string;
	/**
	 * Where the visitor's policy comes from: `manifest()` or `hosted()`
	 * from `@inth/astro`, or `testing()` from `@inth/astro/testing`.
	 *
	 * `manifest()` downloads the schema-3 manifest during `astro build` /
	 * `astro dev` (or at runtime with `source: 'runtime'`) and resolves each
	 * visitor from the manifest table and `/v1/consent/wording`, falling back
	 * to `/v1/consent/init`. `hosted()` asks `/v1/consent/init` for every
	 * visitor. `testing()` resolves default policies in memory with no
	 * backend, and throws in production builds.
	 *
	 * @default manifest()
	 */
	mode?: AstroConsentMode;
	/**
	 * Path of the route the integration injects for `manifest()` mode, which
	 * answers `${routePrefix}/v1/consent/manifest`,
	 * `${routePrefix}/v1/consent/wording`, and `${routePrefix}/v1/consent/init`.
	 * `false` injects nothing, and the browser reads from `projectUrl` directly.
	 *
	 * @default '/api/inth'
	 */
	routePrefix?: string | false;
	/**
	 * What a failed build-time manifest fetch does. `'runtime'` (the
	 * default) logs a warning and the server fetches the manifest at runtime.
	 * `'fail'` stops `astro build` and `astro dev`. The `INTH_ON_BUILD_ERROR`
	 * environment variable overrides this option.
	 */
	onBuildError?: 'fail' | 'runtime';
	/**
	 * Host presentation options (such as `optOutLink` or IAB surfaces). On the
	 * policies session, prompt `container`, `edgeStyle` and `blockUntilChoice`
	 * are ignored; set page blocking with the policy's scroll lock.
	 */
	presentation?: ConsentPresentation;
	/**
	 * A/B experiment on theme and action style. The banner is server-rendered,
	 * so the arm is resolved on the server: per request through
	 * `inthMiddleware({ experimentArm })` with `middleware: false`, or one
	 * fixed `arm` for every visitor.
	 */
	experiment?: ConsentExperiment;
	/** Purposes offered in `testing()` mode or narrowed on the runtime. */
	consentCategories?: AllConsentNames[];
	/** Consent-gated scripts handed to the core script loader. */
	scripts?: Script[];
	/**
	 * Vendors your code declares, each inside a category. A declared vendor
	 * is a service of the page: `client.isVendorAllowed(id)`, scripts with a
	 * matching `vendor`, iframes with `data-vendor` and inert tags with
	 * `data-inth-vendor` follow its category unless the policy holds a gate
	 * of its own for that name. Unrelated to `iab.vendors`.
	 */
	vendors?: Vendor[];
	/** Browser data to remove when its consent permission is revoked. */
	clearOnRevocation?: ClearOnRevocationConfig;
	/**
	 * Load `@inth/integrations` scripts from the Inth script registry.
	 * @default false
	 */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];
	/**
	 * Load the `@inth/integrations` scripts the project added on the Inth
	 * server, next to `scripts`. Inth checks each one's manifest before it
	 * runs any of it, so only known integrations load, with their own consent
	 * settings. A script in `scripts` for the same integration wins. The
	 * manifest runtime that runs them loads on demand. Initial-only.
	 * @default false
	 */
	remoteScripts?: ConsentRuntimeOptions['remoteScripts'];
	/**
	 * Reload the page after consent is revoked.
	 * @default true
	 */
	reloadOnConsentRevoked?: boolean;
	/**
	 * Block `fetch` and XHR requests that match these rules until the
	 * visitor's consent allows them. Omitted or `false` disables it.
	 * `onRequestBlocked` belongs in {@link InthClientOptionsExtension.networkBlocker}.
	 */
	networkBlocker?:
		| Omit<RuntimeNetworkBlockerOptions, 'onRequestBlocked'>
		| false;
	/**
	 * IAB TCF configuration. `false` disables it.
	 */
	iab?: InthIABOptions | false;
	/**
	 * IAB Global Privacy Platform (GPP). `true` or an options object installs
	 * `window.__gpp` via `createSessionGPP` when the page boots.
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
	webMCP?: boolean;
	/** Cookie/localStorage configuration for persisted consent. */
	storageConfig?: StorageConfig;
	/** Locale configuration. */
	i18n?: InthI18nOptions;
	/** Theme tokens applied to the banner and dialog surfaces. */
	theme?: Theme;
	/**
	 * Light or dark for the banner and dialogs. Unset follows the page's
	 * colour scheme; pass `'system'` to follow `prefers-color-scheme`.
	 */
	colorScheme?: InthColorScheme | null;
	/**
	 * Skip the banner's entry animation and the dialogs' enter and exit
	 * animations.
	 */
	disableAnimation?: boolean;
	/** Legal link URLs fallback when the policy does not supply them. */
	legalLinks?: LegalLinks;
	/**
	 * The framework of the site's own islands that read consent. It only
	 * sets the Vite handling that framework's Inth package needs. `'vue'`
	 * keeps `@inth/vue` out of dependency pre-bundling, and the other values
	 * change nothing. The banners and their settings render with no
	 * framework.
	 *
	 * Unset, the integration picks the one of `@astrojs/svelte`,
	 * `@astrojs/react`, `@astrojs/vue` and `@astrojs/solid-js` the site
	 * registers, else `'svelte'`.
	 */
	ui?: InthUIAdapterName;
	/**
	 * Deliver Inth's styles.
	 *
	 * @default true
	 */
	styles?: boolean;
	/**
	 * Module whose default export is a {@link InthClientOptionsExtension},
	 * for anything that cannot be serialized: callbacks, `policies({...})`
	 * session options, scripts with lifecycle hooks.
	 *
	 * A relative path resolves from the project root. Unset, the integration
	 * uses `src/inth.client.ts`, `.js` or `.mjs` when the file exists.
	 */
	clientEntrypoint?: string;
	/**
	 * Register the `pre`-order middleware that populates `Astro.locals.inth`.
	 *
	 * @default true
	 */
	middleware?: boolean | InthMiddlewareOptions;
	/**
	 * Has no effect. The integration reads this option and discards it. The
	 * banners render with no framework, so a missing Astro integration for
	 * {@link InthAstroOptions.ui} no longer fails the build. The option stays
	 * so configs that set it still load.
	 */
	requireUIIntegration?: boolean;
}

/** Serializable IAB TCF options accepted by the integration. */
export interface InthIABOptions {
	/** Set `false` to keep IAB configured but inert. */
	enabled?: boolean;
	/** Pre-loaded vendor list for SSR and client use. */
	gvl?: GlobalVendorList;
	/** IAB-registered CMP ID. */
	cmpId?: number;
	/** CMP version reported through `__tcfapi`. */
	cmpVersion?: number;
	/** Restricts the vendor list to these vendor IDs. */
	vendors?: number[];
	/** Google ad tech providers for the Additional Consent string. */
	additionalConsent?: AdditionalConsentConfig;
	/** Publisher country code used in the TC string. */
	publisherCountryCode?: string;
	/** Publisher restrictions to encode into the TC string and apply to IAB gates. */
	publisherRestrictions?: PublisherRestriction[];
	/** Fetch the vendor list from this URL on the server. */
	gvlUrl?: string;
}

/** Locale configuration accepted by the integration. */
export interface InthI18nOptions {
	/** Force a locale instead of negotiating `Accept-Language`. */
	locale?: string;
	/**
	 * Negotiate the locale from the request's `Accept-Language` header.
	 *
	 * @default true
	 */
	detectLanguage?: boolean;
}

/**
 * Non-serializable additions merged over the integration options in the
 * browser. Default-export this from {@link InthAstroOptions.clientEntrypoint}.
 */
export interface InthClientOptionsExtension {
	/** Scripts added to the integration's `scripts`. */
	scripts?: Script[];
	/** Overrides cleanup targets from the integration options. */
	clearOnRevocation?: ClearOnRevocationConfig;
	/** Replaces {@link InthAstroOptions.networkBlocker}. Use it to pass `onRequestBlocked`. */
	networkBlocker?: RuntimeNetworkBlockerOptions | false;
	callbacks?: ConsentRuntimeOptions['callbacks'];
	/** External CMP owns consent decisions and preferences. */
	consentSource?: ConsentRuntimeOptions['consentSource'];
	/**
	 * Pass `policies({ ... })` to supply session options such as
	 * `onIdentityTokenExpired`, a custom `transport`, or an inline `policy`.
	 */
	contract?: ConsentRuntimeOptions['contract'];
	/** Subject identity (`{ externalId, identityToken }`) forwarded to the session. */
	user?: ConsentRuntimeOptions['user'];
	/** Merged over the serialized theme for slot styles and consent-action variants. */
	theme?: Theme;
	/**
	 * Optional external consent session override. By default the integration's
	 * runtime owns the page's policies session automatically.
	 */
	session?: AstroConsentSession;
}

/** The policies session members the Astro surfaces use. */
export type AstroConsentSession = ControllerSession;

/**
 * The serialized options shape shared by the middleware, the components and
 * the client boot script.
 *
 * @internal
 */
export interface InthResolvedOptions extends Omit<
	InthAstroOptions,
	'middleware' | 'mode' | 'requireUIIntegration' | 'routePrefix'
> {
	/** The configured mode; on the server, with any bundled schema-3 snapshot. */
	mode: AstroConsentMode;
	/** The injected route's prefix, without a trailing slash. Unset with `routePrefix: false`. */
	routePrefix?: string;
	ui: InthUIAdapterName;
	colorScheme?: InthColorScheme;
	middleware: Required<Omit<InthMiddlewareOptions, 'timeoutMs'>> &
		Pick<InthMiddlewareOptions, 'timeoutMs'>;
	inlineStyles: boolean;
	csp?: BrowserCsp;
	/**
	 * Schema-3 manifest fetched during `astro build` for `hosted()` static
	 * banner prerendering. Server-only; stripped by `toClientOptions()`.
	 * @internal
	 */
	staticBannerManifest?: V3Manifest;
	/**
	 * Wording fetched during `astro build` when the manifest does not inline
	 * wording strings. Server-only; stripped by `toClientOptions()`.
	 * @internal
	 */
	staticBannerWording?: V3Wording;
}

/**
 * The part of Astro's CSP the browser needs to tell which inline scripts
 * from a `clientEntrypoint` the policy will block.
 *
 * @internal
 */
export interface BrowserCsp {
	algorithm: 'SHA-256' | 'SHA-384' | 'SHA-512';
	scriptHashes: string[];
}

/**
 * The JSON-serializable server boot config embedded in
 * `<script type="application/json" data-inth-config>`.
 */
export interface AstroServerConfig {
	/** First-paint summary from `resolveFirstPaint()` / `firstPaintForRequest()`. */
	initialFirstPaint?: FirstPaintPayload;
	/** Server-resolved experiment arm, if any. */
	initialExperiment?: ExperimentAssignment | null;
	/** Request geo and language overrides resolved on the server. */
	initialOverrides?: KernelOverrides;
	/** Request privacy signals (`Sec-GPC`). */
	initialPrivacySignals?: { gpc?: boolean };
	/** Resolved ISO territory code (such as `'DE'`, `'US-CA'`, `'JP'`). */
	territory?: string | null;
	/** Pre-loaded IAB vendor list / CMP ID resolved on the server. */
	initialIAB?: {
		cmpId?: number | null;
		gvl?: GlobalVendorList | null;
	};
}

/**
 * Build-time static banner resolved for prerendered `hosted()` pages from the
 * deployment's schema-3 manifest, revealed in the browser only when the
 * prefetched `/v1/consent/init` matches.
 */
export interface AstroStaticBanner {
	branding: ConsentSnapshot['branding'];
	firstPaint: AstroFirstPaint;
	firstPaintPayload: FirstPaintPayload;
	language: string;
	policyHash: string;
	templateSet: string;
}

/** Consent context the middleware attaches to every request. */
export interface InthLocals {
	/** Server boot payload embedded in `<script type="application/json" data-inth-config>`. */
	config: AstroServerConfig;
	/**
	 * Server first-paint envelope and policy view, ready for `<ConsentBanner />`
	 * and `<PrivacyChoicesLink />`. `null` when
	 * unresolved (for example on a prerendered hosted page or after timeout).
	 */
	firstPaint: AstroFirstPaint | null;
	/** Whether the server decided this request should see a banner. */
	shouldShowBanner: boolean;
	/** Whether this render is shared by every visitor (a prerendered route). */
	prerendered: boolean;
	/** Whether a policy was resolved for this request. */
	hasPolicy: boolean;
	/** Whether the resolved policy offers consent UI or required links. */
	hasConsentUI: boolean;
	/** Whether the resolved policy carries the `iab-tcf` adapter. */
	isIAB: boolean;
	/** Server-resolved IAB state for `<IABConsentBanner />`, when applicable. */
	iabState: Readonly<KernelIABState> | null;
	/** Server-resolved experiment assignment, or `null`. */
	experiment: ExperimentAssignment | null;
	/** Check whether a purpose, service, or operation gate is open at first paint. */
	has: (target: HasTarget | LegacyCondition) => boolean;
	/** Normalized request inputs (geo, language, GPC). */
	inputs: {
		country?: string;
		region?: string;
		language?: string;
		gpc?: boolean;
	};
	/** The integration options, as the browser will receive them. */
	options: InthResolvedOptions;
	/** Content Security Policy nonce for this request. */
	nonce?: string;
	/**
	 * Server-resolved branding (`'inth'`, `'c15t'`, `'consent'`, `'none'`),
	 * or `undefined` when the server did not receive a branding answer from
	 * the Inth backend (for example on `manifest()` or prerendered pages).
	 */
	branding?: ConsentSnapshot['branding'];
	/**
	 * Build-time static banner for prerendered `hosted()` / `manifest()` pages,
	 * revealed in the browser when the prefetched `/v1/consent/init` matches.
	 */
	staticBanner?: AstroStaticBanner | null;
}
