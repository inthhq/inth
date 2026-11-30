import type { ConsentKernel } from '@inth/sdk-core';
import { isOptOutConfirmationOpen } from '@inth/sdk-core/surface-actions';
import type { OptOutVia } from '@inth/sdk-core/surface-state';

import { findFocusRestoreEquivalent } from './dom';

/** Inputs for {@link resolveOptOutConfirmationOpen}. */
export interface OptOutConfirmationOpenParams {
	readonly activeUI: string | null;
	readonly confirmationOpen: boolean;
	readonly embedded?: boolean;
	readonly hasStandaloneHost?: boolean;
	readonly honored: boolean;
	readonly isIab: boolean;
	readonly openProp?: boolean;
	readonly sheetsReady?: boolean;
}

/**
 * Format an opt-out confirmation timestamp with `Intl.DateTimeFormat`, falling
 * back to the runtime default locale if `language` is rejected.
 */
export const formatOptOutRecordedAt = function formatOptOutRecordedAt(
	at: number,
	language?: string
): string {
	try {
		return new Intl.DateTimeFormat(language, {
			dateStyle: 'medium',
			timeStyle: 'short',
		}).format(at);
	} catch {
		return new Intl.DateTimeFormat(undefined, {
			dateStyle: 'medium',
			timeStyle: 'short',
		}).format(at);
	}
};

/** Resolve the status banner text for an opt-out confirmation view. */
export const resolveOptOutStatusText = function resolveOptOutStatusText(
	optOutCopy: {
		readonly statusRequest: string;
		readonly statusSignal: string;
	},
	via: OptOutVia | null
): string {
	return via === 'signal' ? optOutCopy.statusSignal : optOutCopy.statusRequest;
};

/**
 * Resolve whether an opt-out confirmation host should render open right now.
 */
export const resolveOptOutConfirmationOpen =
	function resolveOptOutConfirmationOpen(
		params: OptOutConfirmationOpenParams
	): boolean {
		if (params.sheetsReady === false) {
			return false;
		}
		if (params.openProp !== undefined) {
			return params.openProp;
		}
		if (params.embedded && params.hasStandaloneHost) {
			return false;
		}
		return (
			params.confirmationOpen &&
			params.activeUI !== 'dialog' &&
			!params.isIab &&
			params.honored
		);
	};

/**
 * Schedule restoring focus to `opener` (or its remounted equivalent) once the
 * confirmation view closes, provided focus was lost and no dialog or new
 * confirmation view took over.
 */
export const restoreOptOutConfirmationOpener =
	function restoreOptOutConfirmationOpener(
		kernel: ConsentKernel,
		opener: HTMLElement
	): ReturnType<typeof setTimeout> {
		return setTimeout(() => {
			const active = document.activeElement;
			const focusLost =
				!active ||
				active === document.body ||
				active === document.documentElement;
			if (
				focusLost &&
				!isOptOutConfirmationOpen(kernel) &&
				kernel.getSnapshot().activeUI !== 'dialog'
			) {
				findFocusRestoreEquivalent(opener)?.focus({ preventScroll: true });
			}
		}, 0);
	};
