import type {
	AllConsentNames,
	Callbacks,
	ClearOnRevocationConfig,
	ConsentExperiment,
	ConsentPresentation,
	SaveResult,
	NoticeDismissResult,
	ConsentKernel,
	ConsentSnapshot,
	ConsentState,
	HasCondition,
	HasTarget,
	I18nConfig,
	KernelActiveUI,
	KernelOverrides,
	KernelUser,
	LegalLinks,
	OnSurfaceShownPayload,
	OptOutResult,
	OptOutState,
	ResolvedVendor,
	Script,
	StorageConfig,
	Unsubscribe,
	VendorChoice,
} from '@inth/sdk-core';
import type { HostedMode } from '@inth/sdk-core/modes';
import type {
	ConsentRuntime,
	ConsentRuntimeOptions,
	RuntimeNetworkBlockerOptions,
	WithProjectUrl,
} from '@inth/sdk-core/runtime';
import type { ConsentTesting } from '@inth/sdk-core/testing';
import type { Theme } from '@inth/sdk-ui/theme';

import type { BrowserTestingMode } from './testing';
import type { BrowserManifestMode } from './transports/manifest';

/**
 * The modes a script-tag site can name without importing anything.
 *
 * - `hosted` — asks `${projectUrl}/v1/consent/init`, `/v1/consent/state`, and `/v1/consent/commands`.
 * - `manifest` — resolves `/v1/consent/manifest` and `/v1/consent/wording` with fallback to `/v1/consent/init`.
 */
export type ConsentModeName = 'hosted' | 'manifest';

/** Named contract value accepted by `data-contract` or `inth.init({ contract })`. */
export type ConsentContractName = 'policies';

/** Copy and behaviour overrides for the cookie banner. */
export interface ConsentBannerOptions {
	/** Heading. Ignored when policies supply the wording. */
	title?: string;
	/** Body copy. Ignored when policies supply the wording. */
	description?: string;
	/** "Accept all" label. Ignored when policies supply the wording. */
	acceptButtonText?: string;
	/** "Reject all" label. Ignored when policies supply the wording. */
	rejectButtonText?: string;
	/** "Customize" label. Ignored when policies supply the wording. */
	customizeButtonText?: string;
	/** Which legal links to render inline. `null` renders none. */
	legalLinks?: (keyof LegalLinks)[] | null;
	/** IAB banner only: dim the page and stop it scrolling while it is up. */
	scrollLock?: boolean;
	/** IAB banner only: keep focus inside it while it is up. */
	trapFocus?: boolean;
	/** Skip enter and exit transitions. */
	disableAnimation?: boolean;
}

/** Overrides for the preference centre dialog. */
export interface ConsentDialogOptions {
	/** Which legal links to render inline. `null` renders none. */
	legalLinks?: (keyof LegalLinks)[] | null;
}

/** How and where the prebuilt UI mounts. */
export interface ConsentUIOptions {
	/** Copy for browser-specific IAB loading, saving, and pagination states. */
	iab?: {
		loadErrorText?: string;
		saveErrorText?: string;
		/** Replaces the translated "Show more partners" label in every language. */
		moreVendorsText?: string;
	};
	/** Element (or selector) to append the UI host to. Defaults to `document.body`. */
	mountTarget?: HTMLElement | string;
	/** @deprecated Use {@link mountTarget}. Kept for c15t backwards compatibility. */
	container?: HTMLElement | string;
	/** Render inside a shadow root. Defaults to `true`. */
	useShadowDom?: boolean;
	/** @deprecated Use {@link useShadowDom}. Kept for c15t backwards compatibility. */
	shadow?: boolean;
	/**
	 * Colour scheme. Unset or `null` follows the page's colour scheme
	 * (`dark`/`inth-dark`/`light` classes, `data-theme`/`data-color-scheme`
	 * attributes, CSS `color-scheme`, and painted page background luminance).
	 * `'system'` follows `prefers-color-scheme`.
	 * @default null
	 */
	colorScheme?: 'light' | 'dark' | 'system' | null;
	/** Theme tokens, consent action styles and per-part `slots`. */
	theme?: Theme;
	/** Extra CSS appended after the bundled stylesheet. */
	css?: string;
	/** Stylesheets to link inside the UI root. */
	stylesheetUrls?: string[];
	/** Include the bundled stylesheet. Defaults to `true`. */
	styles?: boolean;
	/** Ship the DOM without any class names, for fully custom CSS. */
	noStyle?: boolean;
	/** Skip enter and exit transitions. */
	disableAnimation?: boolean;
	/** Render the banner. Defaults to `true`. */
	banner?: boolean | ConsentBannerOptions;
	/** Render the preference centre. Defaults to `true`. */
	dialog?: boolean | ConsentDialogOptions;
	/** Handler called when settings are opened while `dialog: false`. */
	onOpenSettings?: () => void;
}

/**
 * What {@link ConsentClient.save} records: purposes to grant or deny, and
 * optionally per-service grants under `vendors`.
 */
export type ConsentSaveInput = Partial<ConsentState> & {
	/** Per-service grants, keyed by service or operation id. */
	vendors?: Record<string, boolean>;
};

/** Options every policies browser client accepts. */
export interface ConsentClientBaseOptions extends Pick<
	ConsentRuntimeOptions,
	'consentSource' | 'contract' | 'persistence' | 'scriptLoader' | 'vendors'
> {
	/** Content Security Policy nonce for injected styles and scripts. */
	nonce?: string;
	/** IAB TCF configuration. Requires `@inth/sdk/iab-client` or `inth.iab.js`. */
	iab?: ConsentRuntimeOptions['iab'];
	/** IAB GPP options for `inth.gpp.js`. In ESM, call `mountGPP()` from `@inth/sdk/gpp`. */
	gpp?: ConsentRuntimeOptions['gpp'];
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
	/** Categories the UI offers. */
	consentCategories?: AllConsentNames[];
	/** Third-party scripts to load once their purpose or service is allowed. */
	scripts?: Script[];
	/** Browser data to remove when consent is withdrawn. */
	clearOnRevocation?: ClearOnRevocationConfig;
	/** Load `@inth/integrations` scripts from the Inth script registry. */
	experimentalScriptRegistry?: ConsentRuntimeOptions['experimentalScriptRegistry'];
	/**
	 * Load the `@inth/integrations` scripts the project added on the Inth
	 * server, next to `scripts`. Each keeps its integration's own consent
	 * settings, and a script in `scripts` for the same integration wins. On
	 * by default for the script tag, where `data-remote-scripts="false"`
	 * turns it off; off by default for the npm package. Initial-only.
	 */
	remoteScripts?: boolean;
	/** Reload the page when previously allowed consent is revoked. @default true */
	reloadOnConsentRevoked?: boolean;
	callbacks?: Callbacks;
	storageConfig?: StorageConfig;
	/** Known country, region, language or GPC signal. */
	overrides?: KernelOverrides;
	/** Identified visitor (`{ externalId, identityToken }`). */
	user?: KernelUser;
	/** Locale and custom messages. */
	i18n?: Partial<I18nConfig>;
	/** Privacy policy, cookie policy and terms links. */
	legalLinks?: LegalLinks;
	/** Block network requests by URL until consent. */
	networkBlocker?: RuntimeNetworkBlockerOptions | false;
	/** Gate iframes by consent. On by default. */
	iframeBlocker?: ConsentRuntimeOptions['iframeBlocker'];
	/** `false` grants every category and mounts nothing. */
	enabled?: boolean;
	/** Host layout and behavior options. */
	presentation?: ConsentPresentation;
	/** A/B experiment on prompt/preferences presentation. */
	experiment?: ConsentExperiment;
	/** UI options, or `false` for headless use. */
	ui?: ConsentUIOptions | false;
	/** Package name reported on `window.inth`. */
	pkg?: string;
}

/**
 * Options for `init()` and `createConsentClient()` from `@inth/sdk`,
 * `@inth/sdk/headless` and `@inth/sdk/iab-client`.
 */
export interface ConsentClientOptions extends ConsentClientBaseOptions {
	/** Backend URL: your Inth project URL. Required unless `enabled: false`, `mode: testing()`, or `contract: policies({ transport | policy | backendURL })`. */
	projectUrl?: string;
	/** Policy resolution mode: `hosted()` (default), `manifest()`, or `testing()` in tests. */
	mode?: HostedMode | BrowserManifestMode | BrowserTestingMode | ConsentTesting;
}

/** Options accepted by script-tag builds from `data-*` attributes and `inth.push(['config', ...])`. */
export interface ScriptTagClientOptions extends Omit<
	ConsentClientBaseOptions,
	'contract'
> {
	/**
	 * Optional contract setting. The policies session is the default engine;
	 * `'policies'` (or `data-contract="policies"`) keeps working and is optional.
	 * Pass `policies({ ... })` to supply session options.
	 */
	contract?: ConsentClientBaseOptions['contract'] | ConsentContractName;
	/**
	 * Called at most once per request when `/state` or `/commands` rejects
	 * `identityToken` with HTTP 401. In ES modules, pass this to
	 * `policies({ onIdentityTokenExpired })`.
	 */
	onIdentityTokenExpired?: () =>
		| Promise<string | null | undefined>
		| string
		| null
		| undefined;
	/** Mode: `'hosted'` (default) or `'manifest'`, or `hosted()` / `manifest()`. */
	mode?:
		| ConsentModeName
		| HostedMode
		| BrowserManifestMode
		| BrowserTestingMode
		| ConsentTesting;
	/** Backend origin: your Inth project URL. Required, except in `inth.testing.js`. */
	projectUrl?: string;
}

/** Options for `@inth/sdk/hosted` and the default `inth.js` / `inth.hosted.js` bundles. */
export interface HostedConsentClientOptions extends Omit<
	ScriptTagClientOptions,
	'contract' | 'mode' | 'onIdentityTokenExpired'
> {
	/** Pass policies session options via `policies({ ... })`. */
	contract?: ConsentClientBaseOptions['contract'];
	/** Defaults to hosted. */
	mode?: 'hosted' | HostedMode;
}

/** Options for `inth.testing.js`. */
export interface TestingScriptTagOptions extends Omit<
	ScriptTagClientOptions,
	'mode' | 'projectUrl'
> {
	/** Always testing mode in `inth.testing.js`. */
	mode?: BrowserTestingMode | ConsentTesting;
	/** The testing file needs no backend. */
	projectUrl?: never;
}

/** Handle on a mounted UI. */
export interface ConsentUIHandle {
	readonly host: HTMLElement;
	readonly root: ShadowRoot | HTMLElement;
	update: () => void;
	destroy: () => void;
}

/** Mounts the prebuilt UI for a client. */
export type ConsentUIMounter = (
	client: ConsentClient,
	options?: ConsentUIOptions
) => ConsentUIHandle;

/** Events a client emits, and their payloads. */
export interface ConsentClientEventMap {
	ready: ConsentSnapshot;
	choicesChanged: ConsentSnapshot;
	uiChanged: KernelActiveUI;
	/** @deprecated Use `choicesChanged`. Kept for c15t backwards compatibility. */
	consent: ConsentSnapshot;
	/** @deprecated Use `uiChanged`. Kept for c15t backwards compatibility. */
	ui: KernelActiveUI;
	surfaceShown: OnSurfaceShownPayload;
	error: unknown;
}

/** The page's consent client. */
export interface ConsentClient {
	readonly runtime: ConsentRuntime;
	readonly kernel: ConsentKernel;
	readonly options: ScriptTagClientOptions;
	readonly presentation: ConsentPresentation | undefined;
	readonly theme: Theme | undefined;
	readonly mode: ConsentModeName | 'testing' | 'custom';
	readonly consentCategories: AllConsentNames[];
	readonly ui: ConsentUIHandle | null;
	readonly started: boolean;
	getSnapshot: () => ConsentSnapshot;
	subscribe: (listener: (snapshot: ConsentSnapshot) => void) => Unsubscribe;
	ready: () => Promise<ConsentSnapshot>;
	/** Whether a purpose, a service, or one of a service's operations may run. */
	has: (target: HasTarget | HasCondition<AllConsentNames>) => boolean;
	/** Whether the visitor has recorded a choice (including Reject All) or acknowledged a notice. */
	hasDecided: () => boolean;
	/**
	 * @deprecated Use {@link hasDecided} to check whether a choice was recorded, or {@link has} to check whether consent was granted for a category.
	 * Kept for c15t backwards compatibility; returns `true` after Reject All.
	 */
	hasConsented: () => boolean;
	acceptAll: () => Promise<SaveResult>;
	rejectAll: () => Promise<SaveResult>;
	save: (consents: ConsentSaveInput) => Promise<SaveResult>;
	getDeclaredVendors: () => readonly ResolvedVendor[];
	getVendorChoice: () => Readonly<VendorChoice> | null;
	/** Whether a service may load: equivalent to `has({ service })`. */
	isVendorAllowed: (vendorId: string) => boolean;
	saveIAB: () => Promise<SaveResult>;
	dismissNotice: () => Promise<NoticeDismissResult>;
	optOut: () => Promise<OptOutResult>;
	getOptOutState: () => OptOutState;
	showBanner: () => void;
	openDialog: () => void;
	closeConsentUI: () => void;
	/** @deprecated Use {@link closeConsentUI}. Kept for c15t backwards compatibility. */
	closeDialog: () => void;
	setLanguage: (code: string) => void;
	setOverrides: (overrides: KernelOverrides) => void;
	/** Sign in with `{ externalId, identityToken }`, or sign out with `null` / `undefined`. */
	identify: (user?: KernelUser | null) => Promise<void>;
	on: <EventName extends keyof ConsentClientEventMap>(
		event: EventName,
		listener: (payload: ConsentClientEventMap[EventName]) => void
	) => Unsubscribe;
	mountUI: (options?: ConsentUIOptions) => ConsentUIHandle;
	processIframes: () => void;
	start: () => void;
	dispose: () => void;
}

/**
 * Client options that name the project's backend: a `projectUrl`, a mode
 * that needs none, or a `manifest()` mode that carries its own.
 */
export type ConsentClientOptionsWithBackend<
	Options extends { mode?: unknown } = ConsentClientOptions,
> =
	| WithProjectUrl<Options>
	| (Options & {
			mode: BrowserManifestMode & { readonly projectUrl: string };
	  });
