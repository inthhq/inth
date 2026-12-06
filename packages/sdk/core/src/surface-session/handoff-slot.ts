/**
 * Where a choice an agent prepared waits for the person's Save. The consent
 * tools, loaded on demand, write it and stage it in the dialog; the
 * surfaces only read it, to record their Save as prepared by the agent. A
 * page without the tools carries this file and nothing more of them.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel } from '../consent-kernel.model';
import { sharedRegistry } from '../libs/shared-registry';
import { findSurfaceSession } from './session';
import type { SurfaceSession } from './session';
import type { SurfaceHandoff } from './surface-session-state.model';

/**
 * Shared by every copy of this module, such as the one the consent tools'
 * self-contained chunk carries. Keyed by the surface session, which a
 * deferred kernel keeps when its engine attaches.
 *
 * @internal
 */
export const handoffSlot = sharedRegistry('surface-handoff', () => ({
	/** The prepared choice, and the surface session token it was shown at. */
	current: new WeakMap<
		SurfaceSession,
		{ handoff: SurfaceHandoff; token: number }
	>(),
	/** Ends a hand-off and drops what it staged; set by the consent tools. */
	end: undefined as ((kernel: ConsentKernel) => void) | undefined,
	/** Kernels whose next CMP save confirms a prepared choice. */
	held: new WeakSet<SurfaceSession>(),
}));

/**
 * The prepared choice the open dialog shows on `kernel`, or `null`. Only
 * while the surface it was shown on still shows: a close, a reopen or a
 * commit ends it at once.
 *
 * @internal
 */
export const readSurfaceHandoff = function readSurfaceHandoff(
	kernel: ConsentKernel
): SurfaceHandoff | null {
	const session = findSurfaceSession(kernel);
	const entry = session && handoffSlot.current.get(session);
	return entry && session.isCurrent(entry.token) ? entry.handoff : null;
};

/**
 * Note that the save about to run confirms the prepared choice the dialog
 * shows, when it shows one. Call before the surface hides.
 *
 * @internal
 */
export const holdPreparedSave = function holdPreparedSave(
	kernel: ConsentKernel
): void {
	const session = findSurfaceSession(kernel);
	if (session && readSurfaceHandoff(kernel)) {
		handoffSlot.held.add(session);
	}
};

/**
 * Whether the save running now confirms a prepared choice: one the dialog
 * shows, or one {@link holdPreparedSave} held. Clears the hold.
 *
 * @internal
 */
export const takePreparedSave = function takePreparedSave(
	kernel: ConsentKernel
): boolean {
	const session = findSurfaceSession(kernel);
	const held = session !== undefined && handoffSlot.held.delete(session);
	return held || readSurfaceHandoff(kernel) !== null;
};

/**
 * End a prepared choice because the visitor answered with a blanket choice
 * of their own (Accept all, Reject all): that save is theirs alone.
 *
 * @internal
 */
export const endPreparedChoice = function endPreparedChoice(
	kernel: ConsentKernel
): void {
	const session = findSurfaceSession(kernel);
	if (session) {
		handoffSlot.held.delete(session);
	}
	if (readSurfaceHandoff(kernel)) {
		handoffSlot.end?.(kernel);
	}
};
