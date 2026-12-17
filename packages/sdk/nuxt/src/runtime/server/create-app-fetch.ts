import type { ManifestFetch } from '@inth/sdk/server';

/** `serverFetch()` from `nuxt/server`, bound to the request being answered. */
type FetchAppRoute = (
	path: string,
	init: RequestInit & { forwardHeaders: false }
) => Promise<Response>;

/**
 * A fetch for the consent route on `nuxt/server`. A path that starts with `/`
 * names a route of this app, as it does for the browser, and is answered
 * in-process. Anything else goes to the platform's `fetch`.
 *
 * Nitro v2's `localFetch` did both. Nitro v3 has no `localFetch`.
 *
 * @param fetchAppRoute - Takes a path relative to the app's base URL. It gets
 * `forwardHeaders: false`: the route chooses the headers it relays, and the
 * visitor's cookies are not among them.
 * @param baseURL - `app.baseURL`. A `projectUrl` path includes it, so it is
 * removed before `fetchAppRoute` adds it again.
 * @internal
 */
export const createAppFetch = function createAppFetch(
	fetchAppRoute: FetchAppRoute,
	baseURL = '/'
): ManifestFetch {
	const base = baseURL.replace(/\/+$/u, '');
	return (input, init) => {
		if (
			typeof input !== 'string' ||
			!input.startsWith('/') ||
			input.startsWith('//')
		) {
			return fetch(input, init);
		}
		const path =
			base && (input === base || input.startsWith(`${base}/`))
				? input.slice(base.length) || '/'
				: input;
		return fetchAppRoute(path, { ...init, forwardHeaders: false });
	};
};
