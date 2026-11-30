import type {
	UseNetworkBlockerOptions,
	UsePersistenceOptions,
	UseScriptLoaderOptions,
} from '@inth/react/module-hooks';
import type {
	InthProviderMode,
	InthProviderOptions as ReactProviderOptions,
} from '@inth/react/provider';
import type { Vendor } from '@inth/sdk/engine';
import type { Script } from '@inth/sdk/modules/script-loader';
import type { ReactNode } from 'react';

import type { ConsentState } from './server';

export interface InthProviderProps {
	/**
	 * The visitor's policies consent state produced server-side by
	 * `resolveConsent()` or `createConsentStateHandler()` from
	 * `@inth/tanstack-start/server`. Serializable JSON or a streamed Promise.
	 */
	state: ConsentState | Promise<ConsentState>;
	/** Script tags to manage with the script-loader module. */
	scripts?: Script[];
	/**
	 * Vendors your code declares, each inside a category. A declared vendor
	 * is a service of the page: `has({ service: id })`, scripts with a
	 * matching `vendor`, iframes with `data-vendor` and inert tags with
	 * `data-inth-vendor` follow its category, unless the policy holds a gate
	 * of its own for that name. Unrelated to `iab.vendors`.
	 */
	vendors?: Vendor[];
	/** Remove configured browser data when consent is denied or revoked. */
	clearOnRevocation?: ReactProviderOptions['clearOnRevocation'];
	scriptLoader?: UseScriptLoaderOptions;
	networkBlocker?: UseNetworkBlockerOptions | false;
	/** Enable client-side persistence. Defaults to true. */
	persistence?: boolean | UsePersistenceOptions;
	/** Additional React provider options. */
	options?: InthProviderOptions;
	children: ReactNode;
}

/** The `options` of `InthProvider`. */
export type InthProviderOptions = Omit<
	ReactProviderOptions,
	| 'projectUrl'
	| 'routePrefix'
	| 'mode'
	| 'clearOnRevocation'
	| 'networkBlocker'
	| 'persistence'
	| 'scriptLoader'
	| 'scripts'
	| 'vendors'
	| '__debugPkg'
> & {
	mode?: InthProviderMode;
};

/** Whether `state` is a promise the server streams. @internal */
export const isPending = function isPending(
	state: ConsentState | Promise<ConsentState>
): state is Promise<ConsentState> {
	return typeof (state as PromiseLike<ConsentState>).then === 'function';
};

/**
 * Whether `state` was resolved for this request (streamed or carrying a
 * server-resolved first paint and request clock).
 *
 * @internal
 */
export const startsFromHTML = function startsFromHTML(
	state: ConsentState | Promise<ConsentState> | undefined
): boolean {
	if (state !== undefined && isPending(state)) {
		return true;
	}
	return state?.initialFirstPaint !== undefined && state.now !== undefined;
};
