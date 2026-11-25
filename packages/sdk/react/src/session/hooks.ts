'use client';

import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';

import { useSessionSurface } from '~/context/session-surface-context';
import type { ReactConsentSession } from '~/context/session-surface-context';

/**
 * Level 0 (impl/sdk.md §4.4): the live contract-2 session from
 * `ConsentSessionProvider`, or `null` outside it. Components using it
 * re-render on every session change.
 */
export const useConsentSession = (): ReactConsentSession | null =>
	useSessionSurface()?.session ?? null;

/** The current envelope, or `null` before the policy arrives. */
export const useEnvelope = (): SurfaceEnvelope | null =>
	useSessionSurface()?.envelope ?? null;

/** `none`, `notice` or `choice`; `none` outside a session. */
export const useFirstLayer = (): SurfaceEnvelope['firstLayer'] =>
	useSessionSurface()?.envelope?.firstLayer ?? 'none';

/** One envelope control by id, or `undefined` when the envelope does not offer it. */
export const useControl = (id: string): SurfaceControl | undefined =>
	useSessionSurface()?.envelope?.controls.find((c) => c.id === id);

/** A wording slot (`control.<id>` for a control's label), or `null`. */
export const useText = (slot: string): SurfaceLabel | null =>
	useSessionSurface()?.text.slot(slot) ?? null;

/**
 * The session's one `has()` (impl/sdk.md §3.5): a purpose, `{ service }` or
 * `{ service, operation }`. `false` outside a session.
 */
export const useHas = (target: unknown): boolean =>
	useSessionSurface()?.session.has(target) ?? false;
