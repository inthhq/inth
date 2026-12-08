import { getEventDispatcher } from '@inth/sdk/events';
import type {
	EventDispatcher,
	RuntimeEventDispatcherOptions,
} from '@inth/sdk/events';

import { useConsentContext } from './context';
import { read } from './utils/accessors';
import type { MaybeAccessor } from './utils/accessors';

/**
 * Get the provider's event dispatcher.
 *
 * It delivers to the scripts the provider registered, plus any you pass, and
 * checks consent when it sends, so a revoked category stops the next event.
 * Every dispatcher under one provider shares one pageview history, so a
 * component that mounts again does not replay a navigation.
 *
 * @param options - Extra `scripts`, SPA `pageviews` integrations and
 * injectable `globals`. An accessor is read on each call.
 * @returns A dispatcher with `track` and `pageview`.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const events = useEventDispatcher({ pageviews: ['posthog'] });
 * const location = useLocation();
 * createEffect(
 *   () => location.pathname,
 *   (path) => events.pageview(path)
 * );
 * ```
 */
export const useEventDispatcher = function useEventDispatcher(
	options: MaybeAccessor<RuntimeEventDispatcherOptions> = {}
): EventDispatcher {
	const context = useConsentContext();
	// Built when sending, so the latest options apply to each event.
	const dispatcher = (): EventDispatcher =>
		getEventDispatcher(context.runtime, read(options));
	return {
		pageview: (path) => dispatcher().pageview(path),
		track: (event, properties) => dispatcher().track(event, properties),
	};
};

export type { EventDispatcher, EventProperties } from '@inth/sdk/events';
export type { RuntimeEventDispatcherOptions as UseEventDispatcherOptions };
