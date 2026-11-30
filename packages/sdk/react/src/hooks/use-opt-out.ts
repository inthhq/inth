'use client';

import type { OptOutResult, SaveUISource } from '@inth/sdk/engine';
import { getKernelSession } from '@inth/sdk/iab-support';
import { resolveSessionOptOut } from '@inth/sdk/session';
import type { ConsentSession } from '@inth/sdk/session';
import {
	claimOptInConfirmationHost,
	closeOptOutConfirmation,
	hasOptOutConfirmationHost,
	isActiveOptInConfirmationHost,
	isOptInConfirmationOpen,
	isOptOutConfirmationOpen,
	openOptOutConfirmation,
	optOutConsentSurface,
	readFocusedElement,
	showConsentSurface,
	subscribeOptInConfirmation,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import { useKernel } from '../use-kernel';

/**
 * Trigger an opt-out in one step and open the confirmation view under an
 * opt-out policy. Under any other policy model, open the preference dialog.
 *
 * @returns A stable function that records the opt-out locally without waiting
 * on the network and resolves with the kernel's {@link OptOutResult}.
 * @public
 */
export const useOptOut = function useOptOut(): (context?: {
	uiSource?: SaveUISource;
}) => Promise<OptOutResult> {
	const kernel = useKernel();
	return useCallback(
		async (context?: { uiSource?: SaveUISource }): Promise<OptOutResult> => {
			const before = kernel.getSnapshot();
			if (before.contract !== 2) {
				return optOutConsentSurface(kernel, context);
			}
			const opener = readFocusedElement();
			if (before.externalPermissions !== undefined) {
				showConsentSurface(kernel, 'dialog');
				return { ok: false, reason: 'not-available' };
			}
			const session = getKernelSession(kernel) as ConsentSession | null;
			const beforeState = resolveSessionOptOut(session, before);
			const result = await kernel.commands.optOut({
				uiSource: context?.uiSource ?? before.activeUI,
			});
			if (
				!beforeState.available ||
				(!result.ok && result.reason === 'not-available')
			) {
				closeOptOutConfirmation(kernel);
				showConsentSurface(kernel, 'dialog');
				return result;
			}
			if (before.activeUI === 'dialog') {
				showConsentSurface(kernel, 'none');
			}
			const after = kernel.getSnapshot();
			const afterState = resolveSessionOptOut(
				getKernelSession(kernel) as ConsentSession | null,
				after
			);
			if (afterState.honored && !isOptOutConfirmationOpen(kernel)) {
				openOptOutConfirmation(kernel, opener);
			}
			return result;
		},
		[kernel]
	);
};

const NOT_OPEN = () => false;

/**
 * Whether the opt-out confirmation view is currently open for the active
 * kernel.
 *
 * @internal
 */
export const useOptOutConfirmationOpen =
	function useOptOutConfirmationOpen(): boolean {
		const kernel = useKernel();
		return useSyncExternalStore(
			useCallback(
				(listener: () => void) => subscribeOptOutConfirmation(kernel, listener),
				[kernel]
			),
			() => isOptOutConfirmationOpen(kernel),
			NOT_OPEN
		);
	};

/**
 * Whether a standalone `<OptOutConfirmation />` host is mounted for the
 * active kernel.
 *
 * @internal
 */
export const useHasOptOutConfirmationHost =
	function useHasOptOutConfirmationHost(): boolean {
		const kernel = useKernel();
		return useSyncExternalStore(
			useCallback(
				(listener: () => void) => subscribeOptOutConfirmation(kernel, listener),
				[kernel]
			),
			() => hasOptOutConfirmationHost(kernel),
			NOT_OPEN
		);
	};

/**
 * Whether the two-step opt-in confirmation dialog is currently open for the
 * active kernel.
 *
 * @internal
 */
export const useOptInConfirmationOpen =
	function useOptInConfirmationOpen(): boolean {
		const kernel = useKernel();
		return useSyncExternalStore(
			useCallback(
				(listener: () => void) => subscribeOptInConfirmation(kernel, listener),
				[kernel]
			),
			() => isOptInConfirmationOpen(kernel),
			NOT_OPEN
		);
	};

/**
 * Claim a host slot for the two-step opt-in confirmation dialog and return
 * whether this host should render it right now.
 *
 * @internal
 */
export const useOptInConfirmationHost =
	function useOptInConfirmationHost(): boolean {
		const kernel = useKernel();
		const token = useMemo(() => Symbol('OptInConfirmation'), []);

		useEffect(() => claimOptInConfirmationHost(kernel, token), [kernel, token]);

		return useSyncExternalStore(
			useCallback(
				(listener: () => void) => subscribeOptInConfirmation(kernel, listener),
				[kernel]
			),
			() =>
				isOptInConfirmationOpen(kernel) &&
				isActiveOptInConfirmationHost(kernel, token),
			NOT_OPEN
		);
	};
