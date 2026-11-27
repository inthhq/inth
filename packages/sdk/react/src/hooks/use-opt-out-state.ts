'use client';

import type { OptOutState } from '@inth/sdk/surface-state';
import { useMemo } from 'react';

import { useSessionSurface } from '~/context/session-surface-context';
import { useKernelSelector } from '~/use-kernel-selector';

/**
 * Derive the opt-out display state from the policies session's envelope
 * rights and browser privacy signals.
 *
 * @returns Opt-out availability, exercised status, lock reason (such as GPC),
 * and exercised rights.
 * @public
 */
export const useOptOutState = function useOptOutState(): OptOutState {
	const surface = useSessionSurface();
	const gpcActive = useKernelSelector((snap) => snap.signals?.gpc === true);

	return useMemo<OptOutState>(() => {
		const entries = surface?.rightEntries ?? [];
		const available = entries.length > 0;
		const exercised = entries.filter((entry) => entry.exercised);
		const gpcLocked = entries.some(
			(entry) => entry.control.lockReason === 'signal-active'
		);
		const accountLocked = entries.some(
			(entry) => entry.control.lockReason === 'account-scope'
		);
		const optedOut = exercised.length > 0 || (available && gpcActive);
		let lock: OptOutState['lock'] = null;
		if (gpcLocked) {
			lock = 'gpc-active';
		} else if (accountLocked) {
			lock = 'held-by-account';
		}
		let via: OptOutState['via'] = null;
		if (optedOut) {
			via = gpcLocked || gpcActive ? 'signal' : 'request';
		}
		let scope: OptOutState['scope'] = null;
		if (accountLocked) {
			scope = 'account';
		} else if (optedOut) {
			scope = 'browser';
		}
		let source: OptOutState['source'] = null;
		if (optedOut) {
			source = gpcLocked || gpcActive ? 'gpc' : 'click';
		}
		return {
			at: null,
			available,
			categories: [],
			decidingCategory: null,
			honored: optedOut,
			lock,
			optInPromptAllowedAt: null,
			optedOut,
			reference: null,
			rights: exercised.map((entry) => entry.right) as OptOutState['rights'],
			scope,
			source,
			via,
		};
	}, [surface, gpcActive]);
};
