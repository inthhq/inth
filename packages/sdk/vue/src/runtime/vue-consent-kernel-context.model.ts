/**
 * The types of the Vue side of the policies session runtime: the context
 * `createVueConsentKernelContext` builds, the config it reads and the
 * options it takes. Type-only, so the Nuxt plugin's first-load chunk and
 * `@inth/nuxt`'s options can name them without pulling in the runtime.
 */
import type {
	ConsentExperiment,
	ConsentKernel,
	ConsentSnapshot,
	IABUnavailableError,
	KernelIABState,
} from '@inth/sdk/engine';
import type { IframeBlockerOptions } from '@inth/sdk/modules/iframe-blocker';
import type {
	BlockedRequestInfo,
	NetworkBlockerRule,
} from '@inth/sdk/modules/network-blocker';
import type { StorageConfig } from '@inth/sdk/modules/persistence';
import type { Script } from '@inth/sdk/modules/script-loader';
import type {
	ConsentRuntime,
	ConsentRuntimeIABHandle,
	RuntimeContract,
	RuntimeGPPOptions,
} from '@inth/sdk/runtime';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import type { Ref } from 'vue';

import type { ConsentConfig } from './config';
import type { VueConsentDisplayData } from './display-data.model';
import type { NuxtFirstPaint } from './first-paint-snapshot.model';
import type { VueConsentMode } from './modes.model';
import type { SessionSurface, VueConsentSession } from './session-surface';
import type { RegisteredScripts } from './with-registered-scripts';

/**
 * What the stock banner reads while it waits to hydrate under the Nuxt
 * plugin's deferred context: the server's first paint until it has hydrated,
 * then the live session state. See `deferred/create-deferred-context.ts`.
 *
 * @internal
 */
export interface ConsentBannerView {
	/** The context the banner's composables read. */
	context: VueConsentKernelContext;
	snapshot: Readonly<Ref<ConsentSnapshot>>;
	init: Readonly<Ref<VueConsentDisplayData | undefined>>;
	activeUI: Ref<ConsentActiveUI>;
	storedConsent: Readonly<Ref<ConsentSnapshot['explicitChoice']>>;
	sessionSurface: Readonly<Ref<SessionSurface | null>>;
	/** Resolves once the engine attached; the banner hydrates after it. */
	ready: Promise<void>;
	/** Call once the banner has hydrated. */
	hydrated: () => void;
	/**
	 * Keep the banner on the server's first paint until the returned function
	 * runs, after {@link ConsentBannerView.hydrated}.
	 */
	hold: () => () => void;
}

export interface VueConsentKernelContext {
	/**
	 * The policies session runtime this app renders, or the one a host handed
	 * it (`ownsKernel` is then `false`). Under the Nuxt plugin's deferred
	 * context it is `undefined` until the consent engine attaches;
	 * {@link VueConsentKernelContext.ready} settles then.
	 */
	runtime: ConsentRuntime | undefined;
	/**
	 * Settles once {@link VueConsentKernelContext.runtime} is available.
	 */
	ready: Promise<void>;
	/**
	 * Mounted session IAB CMP handle (`createSessionIAB`); absent before mount
	 * or outside a policy with an `iab-tcf` adapter.
	 */
	iab: ConsentRuntimeIABHandle | undefined;
	/**
	 * Reactive TCF store state from `createSessionIAB`, or `null` when IAB is
	 * not active.
	 */
	iabState: Readonly<Ref<Readonly<KernelIABState> | null>>;
	/** Clears records through the policies session. */
	clearRecords: () => void;
	kernel: ConsentKernel;
	snapshot: Ref<ConsentSnapshot>;
	init: Ref<VueConsentDisplayData | undefined>;
	activeUI: Ref<ConsentActiveUI>;
	storedConsent: Readonly<Ref<ConsentSnapshot['explicitChoice']>>;
	/**
	 * The live `ConsentSession` once started, or `null` before start / on SSR.
	 */
	session: Readonly<Ref<VueConsentSession | null>>;
	/**
	 * The reactive `SessionSurface` rendered by all stock components, folded
	 * directly into the main provider. Backed by `projectFirstPaint` on SSR
	 * and by `createSurfaceController(session)` once the live session starts.
	 */
	sessionSurface: Readonly<Ref<SessionSurface | null>>;
	/**
	 * Whether the stock banner owes a prompt whose container chunk has not
	 * reached the page yet.
	 *
	 * @internal
	 */
	promptPending: Ref<boolean>;
	/**
	 * Whether the visitor's policy enables IAB TCF on an app without `iab`.
	 */
	iabUnavailable: Readonly<Ref<boolean>>;
	ownsKernel: boolean;
	experimentDefinition?: ConsentExperiment;
	/**
	 * Mount the browser side of a runtime this app owns and start the policies
	 * session. A no-op on the server, when already started, and for a borrowed
	 * runtime.
	 */
	start: () => void;
	/**
	 * Change the decision-input overrides (country, region, language) and ask
	 * for the policy again once the runtime runs.
	 */
	setOverrides: (
		overrides: Pick<
			ConsentSnapshot['overrides'],
			'country' | 'language' | 'region'
		>
	) => void;
	/**
	 * Store the visitor's language and refresh the session's policy/wording.
	 */
	setLanguage: (language: string) => void;
	/**
	 * Apply an updated config to a runtime this app owns (used by Nuxt
	 * `updateAppConfig` / HMR).
	 */
	update: (config: RuntimeConsentConfig) => void;
	/**
	 * Add scripts a component decides at runtime to the app's script loader.
	 */
	registerScripts: (scripts: readonly Script[]) => RegisteredScripts;
	dispose: () => void;
	/**
	 * Set by the Nuxt plugin's deferred context only: what the stock banner
	 * reads until it has hydrated.
	 *
	 * @internal
	 */
	bannerView?: ConsentBannerView;
	/**
	 * The engine context's full first-paint `SessionSurface`, when constructed
	 * from `firstPaint`. Reused by Nuxt's deferred banner view during hydration
	 * so the initial client bundle avoids projecting the full banner up front.
	 *
	 * @internal
	 */
	readonly firstPaintSurface?: SessionSurface | null;
}

/**
 * Network-blocker options, mirroring `UseNetworkBlockerOptions` in
 * `@inth/react` and `@inth/svelte`.
 */
export interface UseNetworkBlockerOptions {
	rules: NetworkBlockerRule[];
	enabled?: boolean;
	logBlockedRequests?: boolean;
	onRequestBlocked?: (info: BlockedRequestInfo) => void;
}

export type RuntimeConsentConfig = ConsentConfig & {
	/** Turn consent off (grants all categories, shows no UI, sends nothing). */
	enabled?: boolean;
	scripts?: Script[];
	/**
	 * Content Security Policy nonce stamped on every `<script>` the script
	 * loader creates. A per-script `nonce` takes precedence.
	 */
	nonce?: string;
	storageConfig?: StorageConfig;
	/**
	 * `serverStart: false` starts every `scripts` entry after hydration. By
	 * default a server render starts entries whose first-paint gate is open.
	 */
	scriptLoader?: { serverStart?: boolean };
	/**
	 * Block matching network requests until the mapped consent category is
	 * granted. Omitted or `false` disables the module.
	 */
	networkBlocker?: UseNetworkBlockerOptions | false;
	/**
	 * Consent-gate iframes (YouTube, maps, social embeds). Enabled by default;
	 * pass `false` to opt out or an options object to tune automatic blocking.
	 */
	iframeBlocker?: Omit<IframeBlockerOptions, 'kernel'> | false;
	/**
	 * IAB Global Privacy Platform (`createSessionGPP`): install `window.__gpp`
	 * once the app mounts and keep its GPP string in step with the visitor's
	 * choices.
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
	/**
	 * `policies({ ... })`: pass session options such as
	 * `onIdentityTokenExpired`, `transport`, `policy`, or `backendURL`.
	 */
	contract?: RuntimeContract;
};

/** Where an app sets `iab`, for the fix an {@link IABUnavailableError} names. */
export type VueIABHost = 'nuxt' | 'vue';

/** What `createVueConsentKernelContext` builds a context from. */
export interface VueConsentContextOptions {
	config: RuntimeConsentConfig;
	/** Backend URL when not given inside `mode` or `config.contract`. */
	projectUrl?: string;
	/**
	 * Where the policy comes from: `manifest()`, `hosted()`, or `testing()`.
	 */
	mode?: VueConsentMode;
	/** The request's consent headers (Nuxt), relayed to `/v1/consent/init`. */
	headers?: Record<string, string | undefined>;
	/**
	 * Server-resolved first paint from `resolveFirstPaint()` /
	 * `firstPaintForRequest()`, carried into hydration so SSR and client first
	 * paint match with zero banner flash.
	 */
	firstPaint?: NuxtFirstPaint;
	/** Custom fetch for hosted/manifest transports (mainly tests). */
	fetch?: typeof globalThis.fetch;
	/** A runtime the host owns. The context renders it and starts nothing. */
	runtime?: ConsentRuntime;
	/**
	 * Where the app sets `iab`, named in the fix of an
	 * {@link IABUnavailableError}. Defaults to `'vue'`.
	 */
	host?: VueIABHost;
	/**
	 * Receives the {@link IABUnavailableError} when a policy with an `iab-tcf`
	 * adapter arrives on an app without `iab`.
	 */
	onIABUnavailable?: (error: IABUnavailableError) => void;
	/** Whether to fall back to `@inth/sdk/generated`'s `projectUrl`. Defaults to `true`. */
	useGeneratedProjectUrl?: boolean;
	/**
	 * Holds the script loader until it settles. The static-banner shell
	 * passes one that settles once a tap on the static banner has replayed
	 * into the session, so the loader adopts the scripts the tap started
	 * instead of removing them and inserting them again.
	 *
	 * @internal
	 */
	holdScriptLoader?: PromiseLike<unknown>;
}
