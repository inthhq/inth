import { getSurfaceSession } from '@inth/sdk/engine';
import type { SurfaceSession, SurfaceSessionState } from '@inth/sdk/engine';
import type { Accessor } from 'solid-js';

import { useKernel } from '../../context';
import { fromStore } from '../../utils/accessors';

/**
 * The kernel's surface session and its current state (expanded panel,
 * nested sheets, live region announcements). Every prompt and dialog part
 * on the page reads the same session, so a confirmation or an expanded
 * panel is cleared on the same transitions everywhere.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useSurfaceSession = function useSurfaceSession(): {
	session: SurfaceSession;
	state: Accessor<SurfaceSessionState>;
} {
	const session = getSurfaceSession(useKernel());
	const state = fromStore(
		(listener) => session.subscribe(listener),
		() => session.getState()
	);
	return { session, state };
};
