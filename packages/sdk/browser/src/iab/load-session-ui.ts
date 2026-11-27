/**
 * ESM loader for the contract-2 ordinary session UI (`mountSessionUI`).
 * Swapped for `./load-session-ui-script.ts` in the `inth.iab.js` script-tag
 * build so `inth.iab.js` never bundles `ui/session-ui.ts` directly.
 */

import type {
	SessionUIHandle,
	SessionUIOptions,
	SurfaceSession,
} from '../ui/session-ui';

export type MountSessionUIFn = (
	session: SurfaceSession,
	options?: SessionUIOptions
) => SessionUIHandle;

export const loadSessionUI = async function loadSessionUI(
	_nonce?: string
): Promise<MountSessionUIFn> {
	const mod = await import('../ui/session-ui');
	return mod.mountSessionUI;
};
