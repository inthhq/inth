import type { HasTarget, LegacyCondition } from '@inth/sdk/engine';
import { hasIn } from '@inth/sdk/engine';

import { useGateSelector } from '../use-gate-selector';

/**
 * Whether a purpose, a service or one of a service's operations may run:
 * the one `has()` every framework shares, so all of them answer the same
 * at one snapshot. Server rendering and hydration read no clock; see
 * `useGateSelector`.
 *
 * @param target - A purpose (`'measurement'`), `{ service }` or
 * `{ service, operation }`. A category condition still works and is
 * deprecated.
 * @returns `true` while the target's gate is open.
 *
 * @example
 * ```tsx
 * const analytics = useHas({ service: 'posthog' });
 * ```
 */
export const useHas = function useHas(
	target: HasTarget | LegacyCondition
): boolean {
	return useGateSelector((snap, now) => hasIn(snap, target, now));
};
