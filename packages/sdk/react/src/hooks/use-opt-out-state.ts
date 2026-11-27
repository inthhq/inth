'use client';

import { getKernelSession, onKernelSession } from '@inth/sdk/iab-support';
import type { ConsentSession } from '@inth/sdk/session';
import type { OptOutState } from '@inth/sdk/surface-state';
import { useCallback, useRef, useSyncExternalStore } from 'react';

import { useKernel } from '~/use-kernel';

import {
	EMPTY_OPT_OUT_STATE,
	resolveSessionOptOut,
	sameOptOutState,
} from './session-opt-out.model';

const getServerOptOutState = (): OptOutState => EMPTY_OPT_OUT_STATE;

/**
 * Derive the opt-out display state and receipt from the policies session's
 * policy rights, exercised restrictions, signals, and local log.
 *
 * Returns whether an opt-out is available, whether one is honored (`optedOut`),
 * how it was recorded, why this browser cannot lift it right now, affected
 * categories, the 12-month reprompt timestamp, covered scope (`browser` or
 * `account`), source, recorded time, local reference and canonical rights.
 *
 * @returns The merged opt-out state and receipt (referentially stable when unchanged).
 * @public
 */
export const useOptOutState = function useOptOutState(): OptOutState {
	const kernel = useKernel();
	const cachedRef = useRef<OptOutState>(EMPTY_OPT_OUT_STATE);

	const subscribe = useCallback(
		(listener: () => void) => {
			let unsubSession: (() => void) | undefined;
			const attachSession = () => {
				unsubSession?.();
				const session = getKernelSession(kernel) as ConsentSession | null;
				unsubSession = session?.subscribe(listener);
			};
			attachSession();
			const unsubBridge = onKernelSession(kernel, () => {
				attachSession();
				listener();
			});
			const unsubKernel = kernel.subscribe(listener);
			return () => {
				unsubSession?.();
				unsubBridge();
				unsubKernel();
			};
		},
		[kernel]
	);

	const getSnapshot = useCallback((): OptOutState => {
		const session = getKernelSession(kernel) as ConsentSession | null;
		const next = resolveSessionOptOut(session, kernel.getSnapshot());
		if (sameOptOutState(cachedRef.current, next)) {
			return cachedRef.current;
		}
		cachedRef.current = next;
		return next;
	}, [kernel]);

	return useSyncExternalStore(subscribe, getSnapshot, getServerOptOutState);
};
