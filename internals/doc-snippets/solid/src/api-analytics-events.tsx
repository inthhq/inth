// #region docs:api-analytics-events title="src/analytics-events.tsx"
import { useEventDispatcher } from '@inth/solid';
import { createEffect } from 'solid-js';

/**
 * Sends a PostHog pageview for each new path. Call it once, inside
 * `InthProvider`, with an accessor of your router's current path, such as
 * `() => useLocation().pathname` from Solid Router.
 */
export const usePageviews = (path: () => string) => {
	const events = useEventDispatcher({ pageviews: ['posthog'] });
	createEffect(path, (next) => {
		events.pageview(next);
	});
};

export const SearchButton = (props: { resultCount: number }) => {
	const events = useEventDispatcher();
	return (
		<button
			type="button"
			onClick={() => {
				events.track('search', { resultCount: props.resultCount });
			}}
		>
			Search
		</button>
	);
};
// #endregion docs:api-analytics-events
