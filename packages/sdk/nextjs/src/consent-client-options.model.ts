import type {
	UseNetworkBlockerOptions,
	UsePersistenceOptions,
	UseScriptLoaderOptions,
} from '@inth/react/module-hooks';
import type {
	InthProviderMode,
	InthProviderOptions as ReactProviderOptions,
} from '@inth/react/provider';
import type {
	KernelOverrides,
	KernelUser,
	ServerExperiment,
} from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { FirstPaintPayload } from '@inth/sdk/session';

/**
 * The visitor's resolved policies consent state: serializable first paint,
 * request overrides, and clock. Produced server-side by `resolveConsent()`
 * and consumed by `InthProvider`.
 */
export interface ConsentState {
	/** Server-resolved first paint from `firstPaintForRequest()` / `resolveFirstPaint()`. */
	initialFirstPaint?: FirstPaintPayload;
	/** Request geo/language overrides resolved on the server. */
	initialOverrides?: KernelOverrides;
	/** Request clock (ms), used by server script start. */
	now?: number;
	/** Signed-in user identity (no secrets/tokens in HTML). */
	initialUser?: KernelUser;
	/** Server-resolved experiment arm, if any. */
	experiment?: ServerExperiment;
}

/**
 * Browser options `InthProvider` reads. Set them in `inth.config.ts`, or as
 * `InthProvider` props, which win over the config's.
 */
export interface ConsentClientOptions {
	/** Script tags to manage with the script-loader module. */
	scripts?: Script[];
	/**
	 * Remove configured browser data for initially denied categories after
	 * policy resolution and when consent is later revoked.
	 */
	clearOnRevocation?: ReactProviderOptions['clearOnRevocation'];
	scriptLoader?: UseScriptLoaderOptions;
	networkBlocker?: UseNetworkBlockerOptions | false;
	/** Enable client-side persistence. Defaults to true. */
	persistence?: boolean | UsePersistenceOptions;
	/** Additional React provider options. */
	options?: InthProviderOptions;
}

/**
 * The `options` of `InthProvider` and `defineConsentConfig`.
 */
export type InthProviderOptions = Omit<
	ReactProviderOptions,
	| 'projectUrl'
	| 'mode'
	| 'clearOnRevocation'
	| 'networkBlocker'
	| 'persistence'
	| 'scriptLoader'
	| 'scripts'
	| '__debugPkg'
> & {
	mode?: InthProviderMode;
};
