import {
	prefersReducedMotion,
	subscribeReducedMotion,
} from '@inth/sdk/ui/utils/reduced-motion';
import type { Accessor } from 'solid-js';

import { fromStore } from '../utils/accessors';

const noReducedMotion = (): boolean => false;

/**
 * Whether the visitor asked for reduced motion. It follows the setting as
 * it changes. A server render returns `false`, and so does a hydrating
 * page until hydration has settled.
 *
 * @example
 * ```tsx
 * const reduced = useReducedMotion();
 * <div data-animate={reduced() ? undefined : 'in'} />;
 * ```
 */
export const useReducedMotion = function useReducedMotion(): Accessor<boolean> {
	return fromStore(
		subscribeReducedMotion,
		prefersReducedMotion,
		undefined,
		noReducedMotion
	);
};
