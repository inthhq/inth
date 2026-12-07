'use client';

import { resolveOptOutReceipt } from '@inth/sdk/engine';
import type { ConsentSnapshot } from '@inth/sdk/engine';
import {
	getOptOutReceiptData,
	getServerOptOutReceiptData,
	subscribeOptOutReceiptData,
} from '@inth/sdk/surface-actions';
import { resolveRightsBundle } from '@inth/sdk/surface-state';
import type { OptOutReceiptData, RightsBundle } from '@inth/sdk/surface-state';
import { useCallback, useSyncExternalStore } from 'react';

import { useKernel } from '~/use-kernel';

export { useSurfaceSession } from './use-surface-session-store';

/**
 * This browser's local opt-out receipt data, which says whether a backend
 * answer confirmed the held record's rights.
 *
 * @internal
 */
export const useOptOutReceiptData =
	function useOptOutReceiptData(): Readonly<OptOutReceiptData> {
		const kernel = useKernel();
		return useSyncExternalStore(
			useCallback(
				(listener: () => void) => subscribeOptOutReceiptData(kernel, listener),
				[kernel]
			),
			() => getOptOutReceiptData(kernel),
			() => getServerOptOutReceiptData(kernel)
		);
	};

/**
 * The rights bundle the sale row names (COPY-01, SR-04): the confirmed
 * rights of a held opt-out, else sale, sharing and targeted ads, which
 * every US preset covers. The rights count as confirmed only through the
 * local receipt data, so it must be passed.
 *
 * @internal
 */
export const rightsBundleOf = function rightsBundleOf(
	snapshot: Pick<ConsentSnapshot, 'optOut'>,
	local: Partial<OptOutReceiptData> | null
): RightsBundle {
	return (
		resolveRightsBundle(resolveOptOutReceipt(snapshot, local).rights) ??
		'unknown'
	);
};
