/**
 * Gate one category.
 */

import type { AllConsentNames } from '../protocol/consent-vocabulary.model';
import { useHas } from './use-consent-session';

/**
 * Whether one category may run right now.
 *
 * The value is a boolean, so the subscriber rerenders on the flip and nothing
 * else: a policy re-resolution that leaves the permission alone costs nothing.
 * Under contract 2 it is the session's purpose gate, `useHas(category)`.
 *
 * @example
 * ```tsx
 * function Attribution() {
 *     const allowed = useConsent('measurement');
 *
 *     return allowed ? <VendorInit /> : null;
 * }
 * ```
 *
 * @param category - Category to gate. `necessary` is always allowed.
 * @returns `true` when the category is allowed, `false` while hydration or the
 *   first policy resolution is still outstanding.
 */
export const useConsent = function useConsent(
	category: AllConsentNames
): boolean {
	return useHas(category);
};
