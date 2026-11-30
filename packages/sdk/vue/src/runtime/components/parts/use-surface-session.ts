import { getSurfaceSession } from '@inth/sdk/engine';
import type { SurfaceSession, SurfaceSessionState } from '@inth/sdk/engine';
import { onScopeDispose, shallowRef } from 'vue';
import type { ShallowRef } from 'vue';

import { useConsentKernel } from '../../composables/use-consent-kernel';

/**
 * The kernel's surface session and its current state (expanded panel, nested
 * sheets, live region announcements). Every prompt and dialog part on the
 * page reads the same session.
 *
 * @internal
 */
export const useSurfaceSession = function useSurfaceSession(): {
	session: SurfaceSession;
	state: ShallowRef<SurfaceSessionState>;
} {
	const session = getSurfaceSession(useConsentKernel());
	const state = shallowRef(session.getState());
	if (typeof window !== 'undefined') {
		onScopeDispose(
			session.subscribe(() => {
				state.value = session.getState();
			})
		);
	}
	return { session, state };
};
