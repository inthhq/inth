/**
 * The types of the Solid side of the policies session runtime: the context
 * `createSolidConsentContext` builds, the config it reads and the options
 * it takes. Type-only, so a first-load chunk can name them without pulling
 * in the runtime.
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
import type { Accessor } from 'solid-js';

import type { ConsentConfig } from './config';
import type { SolidConsentDisplayData } from './display-data.model';
import type { SolidConsentMode } from './modes.model';
import type { SolidFirstPaint } from './session-first-paint.model';
import type { SessionSurface, SolidConsentSession } from './session-surface';
import type { RegisteredScripts } from './with-registered-scripts';

export interface SolidConsentContext {
	/**
	 * The policies session runtime this app renders, or the one a host handed
	 * it (`ownsKernel` is then `false`).
	 */
	runtime: ConsentRuntime;
	/**
	 * Mounted session IAB CMP handle (`createSessionIAB`); absent before mount
	 * or outside a policy with an `iab-tcf` adapter.
	 */
	iab: Accessor<ConsentRuntimeIABHandle | undefined>;
	/**
	 * TCF store state from `createSessionIAB`, or `null` when IAB is not
	 * active.
	 */
	iabState: Accessor<Readonly<KernelIABState> | null>;
	/** Clears records through the policies session. */
	clearRecords: () => void;
	kernel: ConsentKernel;
	snapshot: Accessor<ConsentSnapshot>;
	displayData: Accessor<SolidConsentDisplayData | undefined>;
	/**
	 * The live `ConsentSession` once started, or `null` before start and
	 * during a server render.
	 */
	session: Accessor<SolidConsentSession | null>;
	/**
	 * The `SessionSurface` every stock component renders. Backed by
	 * `projectFirstPaint` during a server render and by
	 * `createSurfaceController(session)` once the live session starts.
	 */
	sessionSurface: Accessor<SessionSurface | null>;
	/**
	 * Whether the stock banner owes a prompt that has not reached the page
	 * yet. The links required on every page wait for it, so the page reads
	 * in the order prompt, links, trigger.
	 *
	 * @internal
	 */
	promptPending: Accessor<boolean>;
	/**
	 * Set by the banner while it owes a prompt it has not rendered yet.
	 *
	 * @internal
	 */
	setPromptPending: (pending: boolean) => void;
	/**
	 * Whether the visitor's policy enables IAB TCF on an app without `iab`.
	 */
	iabUnavailable: Accessor<boolean>;
	ownsKernel: boolean;
	experimentDefinition?: ConsentExperiment;
	/** The config the context was built from, with later `update()` calls applied. */
	config: Accessor<RuntimeConsentConfig>;
	/**
	 * Mount the browser side of a runtime this app owns and start the policies
	 * session. A no-op on the server, when already started, and for a borrowed
	 * runtime.
	 */
	start: () => void;
	/**
	 * Store the visitor's language and refresh the session's policy and
	 * wording.
	 */
	setLanguage: (language: string) => void;
	/** Apply an updated config to a runtime this app owns. */
	update: (config: RuntimeConsentConfig) => void;
	/**
	 * Add scripts a component decides at runtime to the app's script loader.
	 */
	registerScripts: (scripts: readonly Script[]) => RegisteredScripts;
	dispose: () => void;
}

/**
 * Network-blocker options, mirroring `UseNetworkBlockerOptions` in
 * `@inth/react`.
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
	 * The consent tools for AI agents over WebMCP. On by default; `false`
	 * turns them off.
	 */
	webMCP?: boolean;
	/**
	 * `policies({ ... })`: pass session options such as
	 * `onIdentityTokenExpired`, `transport`, `policy`, or `backendURL`.
	 */
	contract?: RuntimeContract;
};

/** What `createSolidConsentContext` builds a context from. */
export interface SolidConsentContextOptions {
	config: RuntimeConsentConfig;
	/** Backend URL when not given inside `mode` or `config.contract`. */
	projectUrl?: string;
	/**
	 * Where the policy comes from: `manifest()`, `hosted()`, or `testing()`.
	 */
	mode?: SolidConsentMode;
	/** The request's consent headers, relayed to `/v1/consent/init`. */
	headers?: Record<string, string | undefined>;
	/**
	 * Server-resolved first paint, carried into hydration so the server and
	 * client first paints match.
	 */
	firstPaint?: SolidFirstPaint;
	/** Custom fetch for hosted/manifest transports (mainly tests). */
	fetch?: typeof globalThis.fetch;
	/** A runtime the host owns. The context renders it and starts nothing. */
	runtime?: ConsentRuntime;
	/**
	 * Receives the {@link IABUnavailableError} when a policy with an `iab-tcf`
	 * adapter arrives on an app without `iab`.
	 */
	onIABUnavailable?: (error: IABUnavailableError) => void;
	/** Whether to fall back to `@inth/sdk/generated`'s `projectUrl`. Defaults to `true`. */
	useGeneratedProjectUrl?: boolean;
}
