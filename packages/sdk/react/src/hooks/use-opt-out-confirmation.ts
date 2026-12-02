'use client';

import {
	hasOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { useCallback, useSyncExternalStore } from 'react';

import { useKernel } from '../use-kernel';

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
