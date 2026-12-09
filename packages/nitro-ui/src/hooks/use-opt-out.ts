/**
 * Opt-out hooks: `useOptOutState()` reads what a "Do Not Sell or Share" link
 * and its receipt show; `useOptOut()` and `useOptIn()` change it.
 *
 * Reads from the policies session when `<InthProvider session>` is active, and
 * from the native core otherwise.
 */

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useSyncExternalStore,
} from 'react';

import {
	claimOptOutConfirmationHost,
	isActiveOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	setOptOutConfirmation,
	subscribeOptOutConfirmation,
} from '../lib/opt-out-confirmation';
import type { ConsentSnapshot } from '../protocol';
import { EMPTY_OPT_OUT_STATE } from '../protocol/opt-out.model';
import type {
	OptInResult,
	OptOutRequest,
	OptOutResult,
	OptOutState,
} from '../protocol/opt-out.model';
import { useConsentClient } from '../provider/consent-client-context';
import {
	optInSession,
	optOutSession,
	resolveSessionOptOut,
	sameOptOutState,
} from '../session/opt-out';
import { sessionStore } from '../session/session-store';
import { useConsentSelector } from './use-consent-selector';
import { useActiveConsentSession } from './use-consent-session';

const selectGpcActive = (snapshot: ConsentSnapshot): boolean =>
	snapshot.privacySignals?.gpc.active ?? false;

const noSubscription = (): (() => void) => () => undefined;

/**
 * The opt-out state and receipt: whether the policy offers an opt-out
 * (`available`), whether one is held (`honored`, also `optedOut`), why it
 * cannot be lifted here (`lock`), and the receipt fields `scope`, `source`,
 * `at`, `reference`, and `rights`.
 *
 * @returns The state; the same object while it is unchanged.
 */
export const useOptOutState = function useOptOutState(): OptOutState {
	const client = useConsentClient();
	const session = useActiveConsentSession();
	const gpcActive = useConsentSelector(selectGpcActive);
	// The snapshot is the change signal; the state is the core's own.
	const native = useConsentSelector(
		useCallback(
			(_snapshot: ConsentSnapshot) => client.getOptOutState(),
			[client]
		)
	);
	const cached = useRef<OptOutState>(EMPTY_OPT_OUT_STATE);
	const subscribe =
		session === null ? noSubscription : sessionStore(session).subscribe;
	const read = (): OptOutState | null => {
		if (session === null) {
			return null;
		}
		const next = resolveSessionOptOut(session, gpcActive);
		if (!sameOptOutState(cached.current, next)) {
			cached.current = next;
		}
		return cached.current;
	};
	const fromSession = useSyncExternalStore(subscribe, read, read);
	return fromSession ?? native;
};

/**
 * Opt out of sale, sharing, and targeted advertising in one step. Exercises
 * every right the policy offers that has not been exercised yet, then opens
 * the opt-out confirmation once honored (`ConsentBanner` or a mounted
 * `OptOutConfirmation` draws it).
 *
 * Under a policy without opt-out rights it returns `{ ok: false, reason: 'not-available' }`.
 *
 * @returns A stable function taking an optional `{ uiSource }`.
 */
export const useOptOut = function useOptOut(): (
	request?: OptOutRequest
) => Promise<OptOutResult> {
	const client = useConsentClient();
	const session = useActiveConsentSession();
	return useCallback(
		async (request?: OptOutRequest): Promise<OptOutResult> => {
			if (session === null) {
				const result = await client.optOut(request);
				if (result.ok && client.getOptOutState().honored) {
					setOptOutConfirmation(client, true);
				}
				return result;
			}
			const result = await optOutSession(session, request);
			const gpcActive =
				client.getSnapshot().privacySignals?.gpc.active ?? false;
			if (result.ok && resolveSessionOptOut(session, gpcActive).honored) {
				setOptOutConfirmation(client, true);
			}
			return result;
		},
		[client, session]
	);
};

/**
 * Opt back in by lifting every exercised opt-out right. Show your own opt-in
 * confirmation first and call this from its confirm action. Returns
 * `gpc-active` while Global Privacy Control holds a right and `held-by-account`
 * while the person's account holds one.
 *
 * @returns A stable function, as {@link useOptOut}.
 */
export const useOptIn = function useOptIn(): (
	request?: OptOutRequest
) => Promise<OptInResult> {
	const client = useConsentClient();
	const session = useActiveConsentSession();
	return useCallback(
		(request?: OptOutRequest) =>
			session === null ? client.optIn(request) : optInSession(session, request),
		[client, session]
	);
};

/**
 * Whether this host draws the opt-out confirmation now, and the function
 * that closes it. Only the most recently mounted host draws.
 *
 * @returns `[open, close]`.
 * @internal
 */
export const useOptOutConfirmationHost =
	function useOptOutConfirmationHost(): readonly [boolean, () => void] {
		const client = useConsentClient();
		const token = useMemo(() => Symbol('OptOutConfirmation'), []);
		useEffect(
			() => claimOptOutConfirmationHost(client, token),
			[client, token]
		);
		const subscribe = useCallback(
			(listener: () => void) => subscribeOptOutConfirmation(client, listener),
			[client]
		);
		const read = () =>
			isOptOutConfirmationOpen(client) &&
			isActiveOptOutConfirmationHost(client, token);
		const open = useSyncExternalStore(subscribe, read, read);
		const close = useCallback(() => {
			setOptOutConfirmation(client, false);
		}, [client]);
		return [open, close];
	};
