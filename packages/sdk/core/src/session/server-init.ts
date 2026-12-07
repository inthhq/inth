/**
 * The `/init` answer a server render resolved its first paint with, handed
 * to the browser so the session's first `/init` needs no request.
 *
 * The render already asked `/init` (or read the manifest table) for this
 * visitor's page request, without the subject, the cookie or `Sec-GPC`, so
 * the answer is what the browser's own `/init` would get. The browser uses
 * it once, for the first `init()`, and only when that query asks for the
 * same age cell, registration and language and the answer is still valid.
 * Any other `init()` asks the backend.
 *
 * @packageDocumentation
 * @internal
 */

import type { V3InitQuery } from '@inth/sdk-schema/v3';

import type { ServerInit } from '../consent-kernel.model';
import type { V2Transport, V2View } from './transport';

export type { ServerInit } from '../consent-kernel.model';

const viewOf = (server: ServerInit): V2View => server.view as unknown as V2View;

/** Milliseconds since the page started loading, in a browser; else 0. */
export const pageAgeMs = (): number => {
	const perf = (globalThis as { performance?: { now?: () => number } })
		.performance;
	return typeof document === 'undefined' || typeof perf?.now !== 'function'
		? 0
		: perf.now();
};

const sameLanguage = function sameLanguage(
	asked: string | undefined,
	server: ServerInit
): boolean {
	if (asked === undefined) {
		return server.query.lang === undefined;
	}
	// A render that named no language negotiated one from `Accept-Language`;
	// the answer's wording says which.
	const answered = server.query.lang ?? viewOf(server).wording.language;
	return asked.toLowerCase() === answered.toLowerCase();
};

/**
 * Whether `server` answers `query`: the same age cell, registration and
 * language, and a manifest view still inside its `validUntil` on the
 * server's timeline (`serverTime` plus the page's age).
 */
export const serverInitAnswers = function serverInitAnswers(
	server: ServerInit,
	query: V3InitQuery,
	elapsedMs: number = pageAgeMs()
): boolean {
	if (
		(query.age ?? 'unknown') !== (server.query.age ?? 'unknown') ||
		(query.b ?? '') !== (server.query.b ?? '') ||
		!sameLanguage(query.lang, server)
	) {
		return false;
	}
	const { validUntil, serverTime } = viewOf(server);
	return (
		typeof validUntil !== 'string' ||
		Date.parse(serverTime) + elapsedMs < Date.parse(validUntil)
	);
};

/**
 * The answers a wrapper already offered to an `init()`, across every copy
 * of this module on the page, so one answer serves one `init()` even when
 * two transports wrap it (a streamed state and the session both).
 */
const OFFERED = Symbol.for('inth.server-init.offered');

const offered = function offered(): WeakSet<ServerInit> {
	const scope = globalThis as Record<symbol, WeakSet<ServerInit> | undefined>;
	scope[OFFERED] ??= new WeakSet();
	return scope[OFFERED];
};

/**
 * `transport`, with the first `init()` that reaches it answered from
 * `server`, in a later task, when {@link serverInitAnswers} says so. Every
 * later `init()`, and
 * a first one that does not match, goes to `transport`.
 */
export const withServerInit = function withServerInit(
	transport: V2Transport,
	server: ServerInit
): V2Transport {
	return {
		...transport,
		init(query) {
			const seen = offered();
			if (!seen.has(server)) {
				seen.add(server);
				if (serverInitAnswers(server, query)) {
					// In a later task, as a fetched answer arrives. Applying it
					// renders the banner's envelope; in the caller's task (the
					// engine's mount on a deferred root) that work would make
					// one long task of two.
					return new Promise((resolve) => {
						setTimeout(() => {
							resolve(viewOf(server));
						}, 0);
					});
				}
			}
			return transport.init(query);
		},
	};
};
