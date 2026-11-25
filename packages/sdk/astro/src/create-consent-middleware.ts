/**
 * The middleware factory behind `@inth/astro/middleware`.
 *
 * Kept separate from the entrypoint so it can be constructed with explicit
 * options — the entrypoint binds it to the build-time virtual module, and
 * tests and advanced setups bind it to their own.
 */

import type { APIContext, MiddlewareHandler } from 'astro';

import { waitUntilFromLocals } from './api/create-consent-route-handlers';
import type { InthResolvedOptions } from './inth-options.model';
import { resolveConsentContext } from './server';
import type { ResolveConsentContextOptions } from './server';

/** Options for {@link createConsentMiddleware}. */
export interface ConsentMiddlewareOptions {
	/** Override fetch, mainly for tests. */
	fetch?: typeof globalThis.fetch;
	/**
	 * Contract 2: `firstPaintForRequest` from `@inth/sdk-core/session`; see
	 * `resolveConsentContext`.
	 */
	firstPaint?: ResolveConsentContextOptions['firstPaint'];
	/**
	 * Contract 2: this request's age, registration and verified state for
	 * {@link firstPaint}; see `resolveConsentContext`. Not called for
	 * prerendered routes. One that throws resolves without them.
	 */
	firstPaintInput?: (
		context: APIContext
	) =>
		| ResolveConsentContextOptions['firstPaintInput']
		| Promise<ResolveConsentContextOptions['firstPaintInput']>;
	/**
	 * Resolve this request's banner-experiment arm, for example from a
	 * feature flag or a cookie. Overrides a static `experiment.arm`.
	 * Return `undefined` to run no experiment for the request. Not called
	 * for prerendered routes, which render once for every visitor.
	 */
	experimentArm?: (
		context: APIContext
	) => string | undefined | Promise<string | undefined>;
}

/**
 * `true` when `pathname` is `prefix` or lives underneath it.
 *
 * Segment-aware on purpose: `/api` must not claim `/apidocs`.
 */
const matchesPrefix = function matchesPrefix(
	pathname: string,
	prefix: string
): boolean {
	if (!prefix) {
		return false;
	}
	const normalized = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
	return pathname === normalized || pathname.startsWith(`${normalized}/`);
};

/**
 * The paths this middleware leaves alone.
 *
 * The injected route under `routePrefix` is always in the list. With the
 * manifest served by the same process, letting them through would make the
 * manifest request resolve consent, which fetches the manifest, which
 * resolves consent — a request that never returns. Nothing on those routes
 * renders consent UI, so there is nothing to lose by skipping them.
 *
 * @returns Path prefixes to skip.
 */
const resolveSkipPaths = function resolveSkipPaths(
	options: InthResolvedOptions
): string[] {
	return [options.routePrefix, ...(options.middleware?.skip ?? [])].filter(
		(path): path is string => Boolean(path)
	);
};

/**
 * Build the `pre`-order middleware that populates `Astro.locals.inth`.
 *
 * It reads the consent cookie and the geo/GPC headers, resolves the policy
 * decision through the configured mode, and leaves the result on locals so
 * the components render the right thing on the server and the browser boots
 * without a `/v1/consent/init` roundtrip.
 *
 * A prerendered route is resolved without its request: there is no
 * per-visitor request to read, and resolving one would bake one visitor's
 * geo and cookie into a shared HTML file. Offline mode still resolves its
 * policy, and the browser applies the visitor's own cookie on boot. Use
 * `<ConsentBannerDeferred />` when a cached page still needs live geo.
 *
 * The integration's own route under `routePrefix` is skipped, and so is
 * anything listed in `middleware.skip` — those run `next()` with
 * `Astro.locals.inth` left unset.
 *
 * @param middlewareOptions - Test seams.
 */
export const createConsentMiddleware = function createConsentMiddleware(
	options: InthResolvedOptions,
	middlewareOptions: ConsentMiddlewareOptions = {}
): MiddlewareHandler {
	const skipPaths = resolveSkipPaths(options);

	return async (context, next) => {
		const { pathname } = new URL(context.request.url);
		if (skipPaths.some((prefix) => matchesPrefix(pathname, prefix))) {
			return await next();
		}

		const prerendered = context.isPrerendered === true;
		// Astro warns on any read of a prerendered request's headers, and at
		// build time they hold nothing about a visitor anyway.
		const headers = prerendered ? new Headers() : context.request.headers;
		const experimentArm =
			options.experiment && !prerendered
				? await middlewareOptions.experimentArm?.(context)
				: undefined;
		const firstPaintInput = prerendered
			? undefined
			: await Promise.resolve()
					.then(() => middlewareOptions.firstPaintInput?.(context))
					.catch(() => undefined);
		context.locals.inth = await resolveConsentContext({
			experimentArm,
			fetch: middlewareOptions.fetch,
			firstPaint: middlewareOptions.firstPaint,
			firstPaintInput,
			headers,
			onBackgroundRevalidate: (revalidation) =>
				waitUntilFromLocals(revalidation, context.locals),
			options,
			prerendered,
			url: context.request.url,
		});
		return await next();
	};
};
