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
	ConsentSnapshot,
	ConsentExperiment,
	ConsentPresentation,
	KernelConfig,
	LegalLinks,
	PublisherRestriction,
	Script,
	StorageConfig,
	Vendor,
} from '@inth/sdk/engine';
import type { ConsentMode } from '@inth/sdk/modes';
import type {
	ConsentRuntimeOptions,
	RuntimeGPPOptions,
	RuntimeNetworkBlockerOptions,
} from '@inth/sdk/runtime';
import type {
	PolicyResolution,
	GlobalVendorList,
} from '@inth/sdk/schema/types';
import type { Theme } from '@inth/sdk/ui/theme';
import type { ControllerSession } from '@inth/sdk/ui/utils/envelope-controller';

/**
 * Which framework renders the on-demand dialog islands.
 *
 * Svelte is the default because it is the smallest: its runtime costs
 * roughly 14 KB gzipped against React's ~45 KB. A site that already ships
 * React or Vue reuses it instead of downloading a second framework for one
 * dialog. Unset, the integration picks the one of `@astrojs/svelte`,
 * `@astrojs/react` and `@astrojs/vue` the site registers.
 */
export type InthUIAdapterName = 'svelte' | 'react' | 'vue';

/**
 * How the consent surfaces pick light or dark.
 *
 * Dark mode is the `inth-dark` class on `<html>`, not a
 * `prefers-color-scheme` block, so something has to set it. `'system'`
 * follows `prefers-color-scheme` and keeps following it; `'light'` and
 * `'dark'` pin it. `'none'` leaves the class to the site: Inth never adds
 * or removes it, so a site with its own theme switch toggles it itself.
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
	 * The integration's own init and manifest routes are always skipped, so
	 * this is only for routes of your own that must not resolve consent —
	 * health checks, webhooks, anything that would otherwise pay for a
	 * decision it never renders. A path matches when it is the pathname
	 * exactly or a parent segment of it, so `'/api'` covers `/api/health`.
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
	 * The middleware resolves consent before the page renders, so a slow or
	 * unreachable backend holds the whole response. When the budget runs out
	 * the page renders without the server decision: no banner in the HTML,
	 * optional categories denied, gated scripts and iframes blocked. The
	 * browser then resolves the policy and shows the banner. A manifest
	 * request keeps running and fills the cache for the next render.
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
	 * Your Inth backend: the browser saves consent there with
	 * `POST /v1/consent/records`, `manifest()` reads `${projectUrl}/v1/consent/manifest`, and
	 * `hosted()` asks its `/v1/consent/init`. Required unless `mode` is `testing()`.
	 *
	 * Defaults to `PUBLIC_INTH_PROJECT_URL`, read from the environment or a
	 * `.env` file in the project root when `astro.config.mjs` loads.
	 */
	projectUrl?: string;
	/**
	 * Where the visitor's policy comes from: `manifest()` or `hosted()`
	 * from `@inth/astro`, or `testing()` from `@inth/astro/testing`.
	 *
	 * `manifest()` downloads your project's policy when `astro build` or
	 * `astro dev` starts and resolves each visitor on the server. When the
	 * manifest is unavailable, the server and the consent route ask the
	 * backend's `/v1/consent/init` and log a warning.
	 * `manifest({ source: 'runtime' })` fetches it at runtime instead, so
	 * policy edits apply without a rebuild. `hosted()` asks the backend's
	 * `/v1/consent/init` for every visitor. `testing()` resolves a policy with no
	 * backend, for tests, and throws in production builds.
	 *
	 * @default manifest()
	 */
	mode?: ConsentMode;
	/**
	 * Path of the route the integration injects for `manifest()` mode, which
	 * answers `${routePrefix}/v1/consent/init` and `${routePrefix}/v1/consent/manifest`. A page
	 * whose consent changes after it loads asks it again. `false` injects
	 * nothing, and the browser then asks the backend's `/v1/consent/init` instead; it
	 * never calls a route of your own at that path.
	 *
	 * The route renders on demand, so `astro build` needs a server adapter.
	 * A static site uses `hosted()`, or
	 * `manifest({ resolve: 'browser' })`, which prerenders only
	 * `${routePrefix}/v1/consent/manifest`. `/` is rejected: a catch-all route at the
	 * site root would catch every page.
	 *
	 * @default '/api/inth'
	 */
	routePrefix?: string | false;
	/**
	 * What a failed build-time manifest fetch does. `'runtime'` (the
	 * default) logs a warning, and the server fetches the policy at
	 * runtime, asking the backend's `/v1/consent/init` while the manifest is
	 * unavailable. `'fail'` stops `astro build` and `astro dev`. The
	 * `INTH_ON_BUILD_ERROR` environment variable
	 * overrides this option. The fetch waits at most 10 seconds.
	 */
	onBuildError?: 'fail' | 'runtime';
	/** Host layout and styling constrained by the active policy. */
	presentation?: ConsentPresentation;
	/**
	 * A/B experiment on prompt/preferences presentation. The assigned arm is
	 * merged over `presentation`, exposed as `snapshot.experiment`, and
	 * recorded with the impressions and choices of visitors the banner
	 * showed it to. The banner is server-rendered, so the arm is resolved on
	 * the server: per request through `consentMiddleware({ experimentArm })`
	 * with `middleware: false`, or one fixed `arm` for every visitor.
	 * Built-in assignment is not available on Astro.
	 */
	experiment?: ConsentExperiment;

	/** Categories offered in the banner and preference centre. */
	consentCategories?: AllConsentNames[];

	/** Consent-gated scripts handed to the core script loader. */
	scripts?: Script[];

	/**
	 * Vendors offered for vendor-level consent outside IAB TCF.
	 *
	 * Each vendor sits inside a category. A visitor can allow the category
	 * and still turn one vendor off in the preference dialog, which lists a
	 * switch per vendor under its category. Scripts with a matching
	 * `vendor`, iframes with `data-vendor` and inert tags with
	 * `data-inth-vendor` then stay blocked. Declarations merge with vendors
	 * the backend manifest returns; presentation declared here wins.
	 * Unrelated to `iab.vendors`, which lists IAB vendor IDs.
	 *
	 * @example
	 * ```js
	 * inth({
	 *   vendors: [
	 *     {
	 *       id: 'posthog',
	 *       name: 'PostHog',
	 *       category: 'measurement',
	 *       privacyPolicyUrl: 'https://posthog.com/privacy',
	 *     },
	 *   ],
	 * });
	 * ```
	 */
	vendors?: Vendor[];

	/** Browser data to remove when its consent permission is revoked. */
	clearOnRevocation?: ClearOnRevocationConfig;

	/**
	 * Load `@inth/integrations` scripts from the Inth script registry: each
	 * script the consent manifest lists loads from the registry's URL with an
	 * integrity hash the browser checks. An entry with a release signature
	 * loads once it verifies; pass `{ requireSignatures: true }` to refuse
	 * entries without one, and `signingKeys` to pick the keys. Initial-only. Experimental: its name
	 * and behaviour can change in a minor release.
	 * @default false
	 */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];

	/**
	 * Reload the page after an accept, reject, save or one-click opt-out turns
	 * off a category or vendor that was granted, or after a `consentSource`
	 * withdraws one. Removing a script cannot stop code that already ran, so
	 * the reload starts a document with only permitted code. Waits for the
	 * save or opt-out request. Set `false` to handle revocation yourself.
	 * @default true
	 */
	reloadOnConsentRevoked?: boolean;

	/**
	 * Block `fetch` and XHR requests that match these rules until the
	 * visitor's consent allows them. Omitted or `false` disables it.
	 * `onRequestBlocked` is a callback, so it belongs in
	 * {@link InthClientOptionsExtension.networkBlocker}.
	 */
	networkBlocker?:
		| Omit<RuntimeNetworkBlockerOptions, 'onRequestBlocked'>
		| false;

	/**
	 * IAB TCF configuration. `false` disables it.
	 *
	 * Only the serializable fields are accepted here; a live GVL fetcher
	 * belongs in {@link InthAstroOptions.clientEntrypoint}.
	 */
	iab?: InthIABOptions | false;

	/**
	 * IAB Global Privacy Platform (GPP). `true` or an options object installs
	 * `window.__gpp`, the GPP 1.1 CMP API, when the page boots, and keeps its
	 * GPP string in step with the visitor's choices. Omitted or `false`
	 * leaves it off.
	 *
	 * The GPP code loads with a dynamic `import()` only when this is set, so
	 * pages without it download none of it. The TCF EU section also needs
	 * {@link InthAstroOptions.iab}. GPP stays off when a `consentSource` in
	 * {@link InthAstroOptions.clientEntrypoint} owns consent.
	 *
	 * @example
	 * ```js
	 * inth({
	 *   gpp: { usFallback: 'none' },
	 * });
	 * ```
	 */
	gpp?: RuntimeGPPOptions | boolean;

	/** Cookie/localStorage configuration for persisted consent. */
	storageConfig?: StorageConfig;

	/** Locale and message overrides. */
	i18n?: InthI18nOptions;

	/**
	 * Theme tokens applied to the banner and dialog surfaces. The server
	 * renders them as a `<style id="inth-theme">` next to the config script.
	 */
	theme?: Theme;

	/**
	 * Light or dark for the banner and dialogs.
	 *
	 * `'system'` follows `prefers-color-scheme` and keeps following it as
	 * the visitor changes it. `<ConsentScript />` writes the class from a
	 * tiny inline script in `<head>`, so the server-rendered banner is
	 * already dark on its first paint rather than flashing light.
	 *
	 * `'none'` hands the `inth-dark` class on `<html>` to the site: Inth
	 * neither sets nor clears it, on boot, on ClientRouter navigation or when
	 * a dialog opens. Use it when the site's own theme switch toggles it.
	 * `null` means the same, as it does in the React, Vue and Svelte
	 * providers.
	 *
	 * @default 'system'
	 */
	colorScheme?: InthColorScheme | null;

	/**
	 * Skip the banner's entry animation and the dialogs' enter and exit
	 * animations. `<ConsentBanner disableAnimation>` and the other consent
	 * components take the same prop to override it for one surface.
	 *
	 * Left unset, animations play, and visitors who ask for reduced motion
	 * get none: the stylesheet stops them under `prefers-reduced-motion`,
	 * and the dialog islands follow the same setting.
	 */
	disableAnimation?: boolean;

	/** Legal links rendered inline in the banner and dialog. */
	legalLinks?: LegalLinks;

	/**
	 * Framework used to render the on-demand dialog islands.
	 *
	 * Unset, it is the framework of the one Astro integration among
	 * `@astrojs/svelte`, `@astrojs/react` and `@astrojs/vue` the site
	 * registers, so the dialog reuses a runtime the site already loads. With
	 * none or several of them it is `'svelte'`, which ships the least
	 * JavaScript. Whichever it is, the matching Astro integration has to be
	 * listed in `astro.config`.
	 */
	ui?: InthUIAdapterName;

	/**
	 * Deliver Inth's styles. `<ConsentScript />`, or the banner on a layout
	 * without it, inlines the first-paint rules into the HTML, so no
	 * stylesheet link holds back the page's first paint. The client links
	 * the dialog's rules before mounting it. With
	 * {@link InthAstroOptions.iab} set, IAB banner rules are also inlined,
	 * and its panel rules load only when the IAB dialog opens.
	 *
	 * A Tailwind CSS 3 site links the full base and IAB stylesheets through
	 * the host's CSS pipeline instead of inlining the rules.
	 *
	 * Set to `false` to import `@inth/astro/styles.css` (and the IAB
	 * stylesheet) yourself, for example from a global stylesheet with your
	 * own cascade layers, or to style the surfaces from scratch.
	 *
	 * @default true
	 */
	styles?: boolean;

	/**
	 * Module whose default export is a {@link InthClientOptionsExtension},
	 * for anything that cannot be serialized: callbacks, a custom GVL
	 * fetcher, scripts with lifecycle hooks such as the
	 * `@inth/integrations` helpers.
	 *
	 * A relative path resolves from the project root. Unset, the integration
	 * uses `src/inth.client.ts`, `.js` or `.mjs` when the file exists.
	 *
	 * @example './src/consent-client.ts'
	 */
	clientEntrypoint?: string;

	/**
	 * Register the `pre`-order middleware that populates `Astro.locals.inth`.
	 *
	 * `false` is the same as `{ enabled: false }`. The middleware already
	 * skips the integration's own route under `routePrefix`, so a site that
	 * serves its own manifest does not have to hand-roll one to break the
	 * cycle; use `skip` to add routes of your own.
	 *
	 * @default true
	 */
	middleware?: boolean | InthMiddlewareOptions;

	/**
	 * Fail the build when the Astro integration for {@link InthAstroOptions.ui}
	 * is missing. Set to `false` for banner-only sites, which render no
	 * island at all.
	 *
	 * @default true
	 */
	requireUIIntegration?: boolean;
}

/**
 * IAB TCF options accepted by the integration.
 *
 * The serializable subset of the runtime's `RuntimeIABOptions`: a custom
 * fetcher cannot survive the trip into the injected boot script, so that
 * belongs in {@link InthAstroOptions.clientEntrypoint} instead. A vendor
 * list itself is plain JSON and does travel — see {@link InthIABOptions.gvl}.
 */
export interface InthIABOptions {
	/** Set `false` to keep IAB configured but inert. */
	enabled?: boolean;
	/**
	 * A vendor list to use as-is, instead of fetching one.
	 *
	 * The server needs a GVL to render `<IABConsentBanner />` at all — the
	 * banner names the purposes and counts the vendors — so hosted and
	 * manifest mode get theirs from `/v1/consent/init`. Offline mode has no backend to
	 * ask, which is what this is for: a pinned list, or a fixture in a
	 * demo. It is inlined into the page's boot payload, so keep it trimmed
	 * to the vendors the site actually works with.
	 */
	gvl?: GlobalVendorList;
	/** IAB-registered CMP ID. A hosted backend can supply it through `/v1/consent/init`. */
	cmpId?: number;
	/** CMP version reported through `__tcfapi`. */
	cmpVersion?: number;
	/** Restricts the vendor list to these vendor IDs. */
	vendors?: number[];
	/**
	 * Google ad tech providers for the Additional Consent string. The browser
	 * fetches their names and privacy policies when the CMP mounts.
	 */
	additionalConsent?: AdditionalConsentConfig;
	/** Publisher country code used in the TC string. */
	publisherCountryCode?: string;
	/**
	 * Ignored: Inth always encodes IsServiceSpecific=1.
	 *
	 * @deprecated TCF requires IsServiceSpecific=1. Group-specific scope is
	 * also encoded as 1. Passing `false` logs a warning once and has no
	 * other effect.
	 */
	isServiceSpecific?: boolean;
	/**
	 * Publisher restrictions to encode into the TC string and apply to IAB
	 * gates. Plain data, so it travels to the browser with the rest of these
	 * options. `@inth/sdk/iab` rejects restrictions the vendor list does not allow.
	 */
	publisherRestrictions?: PublisherRestriction[];
	/**
	 * Fetch the vendor list from this URL on the server.
	 *
	 * Goes through the shared in-process cache in `@inth/sdk/server`, so
	 * concurrent renders collapse onto one download. Ignored when
	 * {@link InthIABOptions.gvl} is set.
	 */
	gvlUrl?: string;
}

/** Locale configuration accepted by the integration. */
export interface InthI18nOptions {
	/** Force a locale instead of negotiating `Accept-Language`. */
	locale?: string;
	/** Per-language message overrides, deep-merged over the defaults. */
	messages?: Record<string, unknown>;
	/**
	 * Negotiate the locale from the request's `Accept-Language` header.
	 *
	 * @default true
	 */
	detectLanguage?: boolean;
}

/**
 * Non-serializable additions merged over the integration options in the
 * browser. Default-export this from
 * {@link InthAstroOptions.clientEntrypoint}.
 */
export interface InthClientOptionsExtension {
	/**
	 * Scripts added to the integration's `scripts`.
	 *
	 * Under Astro's CSP, the integration cannot hash an inline
	 * (`textContent`) script from here, because this module only runs in
	 * the browser. The browser logs the hash of each one the policy lacks;
	 * add it to the CSP config's `scriptDirective.hashes`, or move a script
	 * without callbacks into the integration's `scripts` option, which Inth
	 * hashes for you.
	 */
	scripts?: Script[];
	/** Overrides cleanup targets from the integration options. */
	clearOnRevocation?: ClearOnRevocationConfig;
	/**
	 * Replaces {@link InthAstroOptions.networkBlocker}. Use it to pass
	 * `onRequestBlocked`.
	 */
	networkBlocker?: RuntimeNetworkBlockerOptions | false;
	callbacks?: ConsentRuntimeOptions['callbacks'];
	/** External CMP owns consent decisions and preferences. */
	consentSource?: ConsentRuntimeOptions['consentSource'];
	/**
	 * `policyPacks()`: negotiate the policies contract with `/init`. Pass
	 * session options such as `onIdentityTokenExpired` through `policyPacks({ ... })`.
	 */
	contract?: ConsentRuntimeOptions['contract'];
	/** Subject identity forwarded to the backend on `identify`. */
	user?: ConsentRuntimeOptions['user'];
	/**
	 * Cross-domain consent document for `user`, from `@inth/node`
	 * `consents.check()`. Accepts a resolved document, `null`, `undefined`, or
	 * a `Promise`.
	 */
	userConsent?: ConsentRuntimeOptions['userConsent'];
	/**
	 * Merged over the serialized theme for slot styles and consent-action
	 * variants. Design tokens here are not applied: the browser no longer
	 * generates theme CSS, so put tokens in the integration's `theme`.
	 */
	theme?: Theme;
	/**
	 * Contract 2: the page's consent session, from
	 * `createConsentSession({ contract: 2, … })`. The stock banner
	 * (`<ConsentBanner envelope>`), the `<ConsentDialogLink>` triggers and
	 * the preference dialog then render from its envelope, and every press
	 * goes through it (impl/sdk.md §4.2). Start it here or later; the
	 * surfaces render once its envelope arrives. The dialog needs
	 * `ui: 'react'` for now.
	 *
	 * @example
	 * ```ts
	 * const session = createConsentSession({ contract: 2, backendURL });
	 * void session.start();
	 * export default { session };
	 * ```
	 */
	session?: AstroConsentSession;
}

/** The contract-2 session members the Astro surfaces use. */
export type AstroConsentSession = ControllerSession;

/**
 * The serialized options shape shared by the middleware, the components and
 * the client boot script. The browser's copy leaves out what only the server
 * reads: the snapshot, the middleware settings and the build options.
 *
 * @internal
 */
export interface InthResolvedOptions extends Omit<
	InthAstroOptions,
	'middleware' | 'mode' | 'requireUIIntegration' | 'routePrefix'
> {
	/** The configured mode; on the server, with the build's snapshot. */
	mode: ConsentMode;
	/** The injected route's prefix, without a trailing slash. Unset with `routePrefix: false`. */
	routePrefix?: string;
	ui: InthUIAdapterName;
	colorScheme: InthColorScheme;
	middleware: Required<Omit<InthMiddlewareOptions, 'timeoutMs'>> &
		Pick<InthMiddlewareOptions, 'timeoutMs'>;
	/**
	 * Whether the components inline the first-paint rules and the client
	 * links the dialog's when it opens. `false` with `styles: false`, and on
	 * a Tailwind CSS 3 site, whose PostCSS build has to process Inth's rules:
	 * the integration then adds `@inth/astro/styles.css` to every page.
	 */
	inlineStyles: boolean;
	/**
	 * Set when the site turned on Astro's CSP and has a `clientEntrypoint`.
	 * The browser checks the inline scripts that module adds against it.
	 */
	csp?: BrowserCsp;
}

/**
 * The part of Astro's CSP the browser needs to tell which inline scripts
 * from a `clientEntrypoint` the policy will block.
 *
 * @internal
 */
export interface BrowserCsp {
	/** The digest the policy's hashes use. */
	algorithm: 'SHA-256' | 'SHA-384' | 'SHA-512';
	/** Every script hash the policy allows: Inth's and the site's own. */
	scriptHashes: string[];
}

/** Consent context the middleware attaches to every request. */
export interface InthLocals {
	/**
	 * Server-resolved kernel configuration. `<ConsentScript />` and
	 * `<ConsentBanner />` inline it as a JSON data block (see
	 * `buildConfigJSON()`) so the browser boots with no `/v1/consent/init` roundtrip.
	 */
	config: KernelConfig;

	/**
	 * The kernel snapshot derived from {@link InthLocals.config}. Components
	 * read translations, policy UI hints and consent state from here so the
	 * server and the browser agree on first paint.
	 */
	snapshot: ConsentSnapshot;

	/** Whether the server decided this request should see the banner. */
	shouldShowBanner: boolean;

	/**
	 * Whether this render is shared by every visitor, as on a prerendered
	 * route. Consent surfaces then render hidden, and the browser shows
	 * them once it has read the visitor's own cookie.
	 */
	prerendered: boolean;

	/**
	 * Whether a policy rule is resolved for this request. Every Inth consent
	 * surface renders nothing until one is: an unconfigured, failed, or
	 * unmatched resolution leaves nothing to consent to, and the browser shows
	 * the surfaces on its own once a later init supplies a rule.
	 */
	hasPolicy: boolean;

	/**
	 * Whether the resolved rule owes any consent UI. A prompt owes a banner
	 * and a preference center; rights owe a way back to preferences. A `none`
	 * rule with no rights owes neither, so no surface renders while the
	 * permissions it grants apply. `false` until a rule is resolved.
	 */
	hasConsentUi: boolean;

	/** Resolved policy decision, when the transport produced one. */
	decision: PolicyResolution;

	/** Normalized request inputs (geo, language, GPC). */
	inputs: {
		country?: string;
		region?: string;
		language?: string;
		gpc?: boolean;
	};

	/** The integration options, as the browser will receive them. */
	options: InthResolvedOptions;

	/**
	 * Content Security Policy nonce for this request.
	 *
	 * Inth's middleware leaves it unset. Set it from your own middleware,
	 * which runs after Inth's, when your policy allows inline code by nonce
	 * instead of `'unsafe-inline'`. Every inline `<script>` and `<style>`
	 * the Inth components render carries it, and the browser runtime puts
	 * it on the scripts it loads, the gated inline scripts it activates and
	 * the dialog stylesheets it links.
	 *
	 * @example
	 * ```ts
	 * // src/middleware.ts
	 * import { defineMiddleware } from 'astro:middleware';
	 *
	 * export const onRequest = defineMiddleware(async (context, next) => {
	 *   const nonce = crypto.randomUUID();
	 *   if (context.locals.inth) {
	 *     context.locals.inth.nonce = nonce;
	 *   }
	 *   const response = await next();
	 *   response.headers.set(
	 *     'content-security-policy',
	 *     `script-src 'self' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}'`
	 *   );
	 *   return response;
	 * });
	 * ```
	 */
	nonce?: string;
}
