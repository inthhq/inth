/**
 * The middleware factory behind `@inth/astro/middleware`.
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
	 * This request's age, registration, and verified state (from
	 * `readVerifiedState()`) for `resolveFirstPaint()`. Not called for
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
	 * Not called for prerendered routes.
	 */
	experimentArm?: (
		context: APIContext
	) => string | undefined | Promise<string | undefined>;
}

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

const resolveSkipPaths = function resolveSkipPaths(
	options: InthResolvedOptions
): string[] {
	return [options.routePrefix, ...(options.middleware?.skip ?? [])].filter(
		(path): path is string => Boolean(path)
	);
};

/**
 * Build the `pre`-order middleware that populates `Astro.locals.inth`.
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
