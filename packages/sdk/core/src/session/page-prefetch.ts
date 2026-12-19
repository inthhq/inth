/**
 * The `/v1/consent/init` answer the build plugin's inline script
 * (`initPrefetch`) asked for while the bundle downloaded, taken by the
 * session's first `/init` so a single-page app sends one `/init` per page
 * load, not two.
 *
 * The script's request differs from the session's in ways the backend does
 * not answer differently: it names the manifest runtime level (the level a
 * request without one gets) and carries the journey, which the backend
 * only records. Everything that picks the answer must match: the project
 * URL, no country, region or GPC override other than the browser's own
 * signal, the same language, no age, no build registration and no
 * experiment arm, and no cookies (a `same-origin` request to another
 * origin sends none). The answer must be schema 3. Anything else, and any
 * later `/init`, goes to the backend.
 *
 * @packageDocumentation
 * @internal
 */

import type { V3InitQuery } from '@inth/sdk-schema/v3';
import {
	isV3InitBody,
	parseV3InitOutputWire as parseV3InitOutput,
} from '@inth/sdk-schema/v3-wire';

import { PREFETCH_WINDOW_KEY } from '../libs/page-globals';
import type { PrefetchEntry } from '../libs/prefetch/prefetch.api';
import {
	createRuntimeRequestContextMatcher,
	matchesStoredRequestContext,
} from '../libs/request-context';
import { pageAgeMs } from './server-init';
import type { V2Transport, V2View } from './transport';

/**
 * How long the first `/init` waits for the script's answer before it asks
 * the backend itself: the transport's own `/init` timeout.
 */
const PREFETCH_WAIT_MS = 10_000;

type PrefetchWindow = Window & {
	[PREFETCH_WINDOW_KEY]?: Record<string, PrefetchEntry>;
};

const sameOrigin = function sameOrigin(url: string): boolean {
	try {
		return new URL(url).origin === window.location.origin;
	} catch {
		return false;
	}
};

const lower = (value: string | null | undefined): string | null =>
	value ? value.toLowerCase() : null;

/**
 * The view in a prefetched answer: schema 3, sent with no experiment arm,
 * and in `language` when set. `undefined` for anything else, or a failed
 * request.
 */
const readView = async function readView(
	entry: PrefetchEntry,
	language: string | null
): Promise<V2View | undefined> {
	try {
		const data = await entry.promise;
		const body: unknown = data?.init;
		if (!isV3InitBody(body) || data?.metadata?.experiment) {
			return undefined;
		}
		const view: V2View = parseV3InitOutput(body);
		// Like a server render's answer, it is used only inside its
		// `validUntil` on the server's timeline (`serverTime` plus the page's age).
		const expired =
			typeof view.validUntil === 'string' &&
			Date.parse(view.serverTime) + pageAgeMs() >= Date.parse(view.validUntil);
		return expired ||
			(language !== null && lower(view.wording.language) !== language)
			? undefined
			: view;
	} catch {
		return undefined;
	}
};

/**
 * Takes the one prefetched answer that answers `query` sent to
 * `backendURL`, and removes it from the page, so no other runtime uses it.
 *
 * @returns Its view once it arrives (`undefined` when the request failed or
 * the answer does not fit), or `undefined` when no single entry matches.
 */
export const takePagePrefetch = function takePagePrefetch(
	backendURL: string,
	query: V3InitQuery
): Promise<V2View | undefined> | undefined {
	if (
		typeof window === 'undefined' ||
		query.b ||
		(query.age ?? 'unknown') !== 'unknown'
	) {
		return undefined;
	}
	const entries = (window as PrefetchWindow)[PREFETCH_WINDOW_KEY];
	const matcher = createRuntimeRequestContextMatcher({
		credentials: 'omit',
		projectUrl: backendURL,
	});
	if (!entries || !matcher) {
		return undefined;
	}
	const cookieless = sameOrigin(matcher.projectUrl)
		? ['omit']
		: ['omit', 'same-origin'];
	const asked = lower(query.lang);
	const matches = Object.entries(entries).filter(([, { requestContext }]) => {
		if (!requestContext) {
			return false;
		}
		const credentials = requestContext.credentials ?? 'omit';
		const language = lower(requestContext.language);
		return (
			cookieless.includes(credentials) &&
			matchesStoredRequestContext(requestContext, {
				...matcher,
				credentials,
			}) &&
			(requestContext.country ?? null) === null &&
			(requestContext.region ?? null) === null &&
			(language === null || language === asked)
		);
	});
	const [match] = matches;
	if (matches.length !== 1 || !match) {
		return undefined;
	}
	const [key, entry] = match;
	Reflect.deleteProperty(entries, key);
	// The answer's wording says which language it is in: a request that named
	// none got the one the backend negotiated, and a route can pick its
	// wording from `lang` rather than the `Accept-Language` the script sent.
	return readView(entry, asked);
};

const settleWithin = async function settleWithin<T>(
	pending: Promise<T | undefined>,
	ms: number
): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => {
			resolve(undefined);
		}, ms);
	});
	try {
		return await Promise.race([pending, expired]);
	} finally {
		clearTimeout(timer);
	}
};

/**
 * `transport`, with its first `init()` answered from the page's prefetched
 * `/v1/consent/init` when {@link takePagePrefetch} finds a matching one.
 * Every later `init()`, and a first one with no usable answer, goes to
 * `transport`.
 */
export const withPagePrefetch = function withPagePrefetch(
	transport: V2Transport,
	backendURL: string
): V2Transport {
	let first = true;
	return {
		...transport,
		async init(query) {
			const early = first ? takePagePrefetch(backendURL, query) : undefined;
			first = false;
			const view = early && (await settleWithin(early, PREFETCH_WAIT_MS));
			return view ?? (await transport.init(query));
		},
		setTerritory(territory) {
			// The page prefetched a visit using automatic location detection.
			if (territory) {
				first = false;
			}
			transport.setTerritory?.(territory);
		},
	};
};
