/**
 * The context `InthProvider` fills. It holds the runtime context, not a
 * state snapshot: each hook reads the signal it needs, so a component
 * updates only where that value is used.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentKernel } from '@inth/sdk/engine';
import { createContext, useContext } from 'solid-js';

import type { SolidConsentContext } from './runtime/solid-consent-context.model';

/**
 * `null` outside a provider, so {@link useConsentContext} can name the fix
 * instead of Solid's generic missing-context error.
 */
export const ConsentContext = createContext<SolidConsentContext | null>(null);

/**
 * Reads the runtime context from the nearest provider.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useConsentContext =
	function useConsentContext(): SolidConsentContext {
		const context = useContext(ConsentContext);
		if (!context) {
			throw new Error(
				'inth: no kernel in context. Wrap your app with <InthProvider options={...}> from @inth/solid.'
			);
		}
		return context;
	};

/**
 * Reads the kernel from the nearest provider.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useKernel = function useKernel(): ConsentKernel {
	return useConsentContext().kernel;
};
