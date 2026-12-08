import {
	claimOptInConfirmationHost,
	hasOptOutConfirmationHost,
	isActiveOptInConfirmationHost,
	isOptInConfirmationOpen,
	isOptOutConfirmationOpen,
	subscribeOptInConfirmation,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { onSettled } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useKernel } from '../context';
import { fromStore } from '../utils/accessors';

/**
 * Whether the opt-out confirmation is open for the kernel in context.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useOptOutConfirmationOpen =
	function useOptOutConfirmationOpen(): Accessor<boolean> {
		const kernel = useKernel();
		return fromStore(
			(listener) => subscribeOptOutConfirmation(kernel, listener),
			() => isOptOutConfirmationOpen(kernel)
		);
	};

/**
 * Whether a standalone `<OptOutConfirmation />` is mounted for the kernel
 * in context.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useHasOptOutConfirmationHost =
	function useHasOptOutConfirmationHost(): Accessor<boolean> {
		const kernel = useKernel();
		return fromStore(
			(listener) => subscribeOptOutConfirmation(kernel, listener),
			() => hasOptOutConfirmationHost(kernel)
		);
	};

/**
 * Whether the two-step opt-in confirmation is open for the kernel in
 * context.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useOptInConfirmationOpen =
	function useOptInConfirmationOpen(): Accessor<boolean> {
		const kernel = useKernel();
		return fromStore(
			(listener) => subscribeOptInConfirmation(kernel, listener),
			() => isOptInConfirmationOpen(kernel)
		);
	};

/**
 * Claims a host slot for the two-step opt-in confirmation once the caller
 * has mounted, and releases it with the calling owner.
 *
 * @returns An accessor of whether this host renders the confirmation now:
 * it is open and this host holds the active slot.
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useOptInConfirmationHost =
	function useOptInConfirmationHost(): Accessor<boolean> {
		const kernel = useKernel();
		const token = Symbol('OptInConfirmation');
		onSettled(() => claimOptInConfirmationHost(kernel, token));
		return fromStore(
			(listener) => subscribeOptInConfirmation(kernel, listener),
			() =>
				isOptInConfirmationOpen(kernel) &&
				isActiveOptInConfirmationHost(kernel, token)
		);
	};
