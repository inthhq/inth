import type { GlobalVendorList } from '@inth/sdk/engine';
import type { IABHandle, CreateIABOptions } from '@inth/sdk/iab';
import { createContext } from 'react';

/**
 * The IAB slice hooks read: the live CMP handle plus the preference-centre
 * tab, which is UI state rather than consent state.
 *
 * @internal
 */
export interface IABContextValue {
	/** The mounted CMP, or `null` until one is ready. */
	handle: IABHandle | null;
	/** A client allowlist requires loaded vendor data before displaying summary copy. */
	filtered?: boolean;
	/** Publisher vendors used by the summary before the CMP mounts. */
	customVendors?: CreateIABOptions['customVendors'];
	/** Configured CMP ID, used before the CMP mounts and during SSR. */
	initialCmpId?: number;
	/** Configured GVL (`null` explicitly disables IAB), used before mount and during SSR. */
	initialGvl?: GlobalVendorList | null;
	/** Configured publisher restrictions, used before mount and during SSR. */
	publisherRestrictions?: CreateIABOptions['publisherRestrictions'];
	/** Configured vendor allowlist, used to narrow `initialGvl` before mount and during SSR. */
	vendors?: number[];
	/**
	 * Run an action against the CMP: at once when the handle exists,
	 * otherwise once it mounts. A server-rendered banner is clickable before
	 * the provider's effect has created the handle, and those clicks must
	 * record consent rather than vanish.
	 */
	run?: (action: (handle: IABHandle) => void | Promise<void>) => Promise<void>;
	/** Which preference-centre tab is showing. */
	tab: 'purposes' | 'vendors';
	/** Tab explicitly requested via `setTab`, or `null` while using the default. */
	requestedTab?: 'purposes' | 'vendors' | null;
	/** Monotonic counter incremented on every explicit `setTab` call. */
	requestedTabVersion?: number;
	/** Switch preference-centre tabs. */
	setTab: (tab: 'purposes' | 'vendors') => void;
}

/**
 * Context carrying the IAB CMP handle.
 *
 * It lives in its own module, away from `iab-provider.tsx`, because that
 * file statically imports `createIAB` from `@inth/sdk/iab`. A provider handed
 * an externally owned runtime already has a CMP and must be able to publish
 * it here without pulling the TCF encoder into its chunk.
 *
 * @internal
 */
export const IABContext = createContext<IABContextValue | null>(null);
IABContext.displayName = 'InthIABContext';
