/**
 * The opt-out hooks `@inth/react` has, over the native core's opt-out:
 * `useOptOutState()` reads what a "Do Not Sell or Share" link and its receipt
 * show, and `useOptOut()` and `useOptIn()` change it.
 */

import { useCallback } from 'react';

import type { ConsentSnapshot } from '../protocol';
import type {
	OptInResult,
	OptOutRequest,
	OptOutResult,
	OptOutState,
} from '../protocol/opt-out.model';
import { useConsentClient } from '../provider/consent-client-context';
import { useConsentSelector } from './use-consent-selector';

/**
 * The opt-out state and receipt, web's `OptOutState`: whether the policy
 * offers an opt-out (`available`), whether one is held (`honored`, also
 * `optedOut`), why it cannot be lifted here (`lock`), and the receipt fields
 * `scope`, `source`, `at`, `reference` and `rights`. Rerenders when the native
 * snapshot changes and the state with it.
 *
 * @returns The state; the same object while it is unchanged.
 *
 * @example
 * ```tsx
 * const optOut = useOptOutState();
 * if (!optOut.available) return null;
 * return optOut.honored ? <Text>You opted out</Text> : <DoNotSellLink />;
 * ```
 */
export const useOptOutState = function useOptOutState(): OptOutState {
	const client = useConsentClient();
	const select = useCallback(
		// The snapshot is the change signal; the state is the core's own.
		(_snapshot: ConsentSnapshot) => client.getOptOutState(),
		[client]
	);
	return useConsentSelector(select);
};

/**
 * Opt out of sale, sharing and targeted ads in one step: web's `useOptOut()`.
 * It exercises every right the policy offers and the person has not
 * exercised. Under a policy without opt-out rights it answers `not-available`;
 * open your preferences instead.
 *
 * @returns A stable function. Pass `{ uiSource }` to name the surface the
 * person used; by default the open one, else `none` for your own UI.
 */
export const useOptOut = function useOptOut(): (
	request?: OptOutRequest
) => Promise<OptOutResult> {
	const client = useConsentClient();
	return useCallback(
		(request?: OptOutRequest) => client.optOut(request),
		[client]
	);
};

/**
 * Opt back in: lift every exercised opt-out right. Show your own opt-in
 * confirmation first and call this from its confirm button, as California
 * asks for two steps. It answers `gpc-active` while Global Privacy Control
 * holds a right and `held-by-account` while the person's account holds one.
 * Don't ask before `useOptOutState().optInPromptAllowedAt`.
 *
 * @returns A stable function, as {@link useOptOut}.
 */
export const useOptIn = function useOptIn(): (
	request?: OptOutRequest
) => Promise<OptInResult> {
	const client = useConsentClient();
	return useCallback(
		(request?: OptOutRequest) => client.optIn(request),
		[client]
	);
};
