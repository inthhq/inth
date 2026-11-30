import type { IABConfig, KernelOverrides, LegalLinks } from '@inth/sdk/engine';
import type { CreateIABOptions } from '@inth/sdk/iab';
import type { HostedMode } from '@inth/sdk/modes';
import type {
	ConsentRuntimeOptions,
	RuntimeGPPOptions,
	RuntimeNetworkBlockerOptions,
	RuntimePersistenceOptions,
	RuntimeScriptLoaderOptions,
} from '@inth/sdk/runtime';
import type { PolicyPacksOptions } from '@inth/sdk/session';
import type { Theme, UIOptions } from '@inth/sdk/ui/theme';

import type { SerializedFirstPaint } from './first-paint.model';
import type { KitMode } from './kit/kit-locals.model';
import type { SvelteTestingMode } from './testing';
import type { SvelteManifestMode } from './transports/manifest';
import type { DialogPreload } from './warm-dialog';

/** IAB options a provider accepts, or `false` to leave IAB unmounted. */
export type ProviderIABOptions =
	| (Partial<Omit<CreateIABOptions, 'kernel' | 'gvl'>> &
			Partial<Pick<IABConfig, 'enabled' | 'cmpId' | 'cmpVersion' | 'vendors'>> &
			Partial<Pick<CreateIABOptions, 'gvl'>>)
	| false;

/**
 * Options for the script-loader module.
 *
 * The runtime's own contract, re-exported under this package's `use*`
 * naming so the Svelte hooks and the runtime cannot drift apart.
 */
export type UseScriptLoaderOptions = RuntimeScriptLoaderOptions;

/**
 * Options for the network-blocker module.
 */
export type UseNetworkBlockerOptions = RuntimeNetworkBlockerOptions;

/**
 * Options for the persistence module.
 */
export type UsePersistenceOptions = RuntimePersistenceOptions;

/** Mode values accepted by `<InthProvider mode>`. */
export type SvelteConsentMode =
	| HostedMode
	| SvelteManifestMode
	| SvelteTestingMode;

/**
 * Options accepted by `<InthProvider>`.
 *
 * Runs the policies session by default — no `contract` option is needed. Pass
 * `contract: policyPacks({ ... })` when configuring session-level options such
 * as a custom `transport`, inline `policy`, or `onIdentityTokenExpired`.
 */
export interface ConsentManagerOptions
	extends
		Omit<
			ConsentRuntimeOptions,
			| 'projectUrl'
			| 'createIAB'
			| 'firstPaint'
			| 'gpp'
			| 'iab'
			| 'loadGPP'
			| 'mode'
			| 'pkg'
			| 'prefetch'
			| 'testing'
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
	/**
	 * Backend URL, relative (`/api/inth`) or absolute. Setting it is how the
	 * provider talks to the hosted backend. Defaults to the URL
	 * `consentManifest()` from `@inth/svelte/vite` read from
	 * `VITE_INTH_PROJECT_URL`. Initial-only: remount the provider to change it.
	 */
	projectUrl?: string;
	/**
	 * How the visitor's policy is resolved. Initial-only.
	 *
	 * - Omitted, or `hosted()` from `@inth/svelte`: ask
	 *   `${projectUrl}/v1/consent/init`.
	 * - `manifest()` from `@inth/svelte`: resolve from the schema-3 consent
	 *   manifest and `/v1/consent/wording`, falling back to `/v1/consent/init`.
	 * - `testing()` from `@inth/svelte/testing`: resolve default policies in
	 *   memory with no backend, for tests. Throws in production builds.
	 */
	mode?: SvelteConsentMode;
	/**
	 * Called when a signed-in request receives an expired `identityToken` error;
	 * return a fresh token to retry. Shorthand for
	 * `contract: policyPacks({ onIdentityTokenExpired })`.
	 */
	onIdentityTokenExpired?: PolicyPacksOptions['onIdentityTokenExpired'];
	/**
	 * Server-resolved first paint from `resolveFirstPaint()` /
	 * `loadConsent()`. Seeds server HTML and initial hydration so there is no
	 * banner flash.
	 */
	firstPaint?: SerializedFirstPaint;
	/** IAB TCF configuration. Pass `false` to disable the TCF addon. */
	iab?: ProviderIABOptions;
	/**
	 * IAB Global Privacy Platform (GPP 1.1). Installs `window.__gpp` when
	 * the provider mounts and keeps the GPP string in step with the
	 * visitor's choices via `createSessionGPP`.
	 */
	gpp?: RuntimeGPPOptions | boolean;
	/** Links rendered in the banner and preference-center footers. */
	legalLinks?: LegalLinks;
	/**
	 * When `ConsentDialog` starts loading before its first open.
	 * @default 'idle'
	 */
	preloadDialog?: DialogPreload;
	/**
	 * Whether the stock surfaces add their own stylesheets.
	 * @default true
	 */
	styles?: boolean;
	/**
	 * Slot styles and consent-action variants.
	 */
	theme?: Theme;
}

export type SvelteUIOptions = UIOptions;

/** Public policy lifecycle callbacks. */
export type InthProviderCallbacks = NonNullable<
	ConsentRuntimeOptions['callbacks']
>;

/**
 * What `loadConsent` from `@inth/svelte/kit` returns as `consent`, for
 * `<InthProvider state>`. Every field is serializable, so a SvelteKit
 * `load` can return it.
 */
export interface InthProviderState {
	/**
	 * How `inthHandle()` resolves the visitor, as data: `manifest()`,
	 * `hosted()` or `testing()`.
	 */
	mode: KitMode;
	/**
	 * The server-resolved policies first paint, when available (omitted on
	 * prerendered pages, in testing mode, or when upstream timed out/failed).
	 */
	firstPaint?: SerializedFirstPaint;
	/** Request-derived overrides (country, region, language). */
	overrides?: KernelOverrides;
	/** Request-detected privacy signals (such as `Sec-GPC: 1`), kept separate from `overrides.gpc`. */
	initialPrivacySignals?: { gpc?: boolean };
	/** Server clock instant (epoch ms) when the request was handled. */
	now?: number;
	/** The Inth backend. Saves go here. */
	projectUrl?: string;
	/**
	 * Prefix of the app's consent route, such as `/api/inth`, when
	 * `inthHandle()` was given one.
	 */
	routePrefix?: string;
}
