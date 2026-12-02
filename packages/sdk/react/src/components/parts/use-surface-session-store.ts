'use client';

import { getSurfaceSession } from '@inth/sdk/engine';
import type { SurfaceSession, SurfaceSessionState } from '@inth/sdk/engine';
import { useSyncExternalStore } from 'react';

import { useKernel } from '~/use-kernel';

/**
 * The kernel's surface session and its current state. Every Privacy
 * Choices part on the page reads the same session, so a confirmation or an
 * expanded panel is cleared on the same transitions everywhere (PERM-16).
 *
 * Kept separate from `use-surface-session.ts` so contract-2 surfaces do not
 * pull in `resolveOptOutReceipt` and `consent-copy`.
 *
 * @internal
 */
export const useSurfaceSession = function useSurfaceSession(): {
	session: SurfaceSession;
	state: SurfaceSessionState;
} {
	const session = getSurfaceSession(useKernel());
	const state = useSyncExternalStore(
		session.subscribe,
		session.getState,
		session.getState
	);
	return { session, state };
};
