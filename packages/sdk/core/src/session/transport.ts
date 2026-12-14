/**
 * Schema-3 consent routes: `GET /v1/consent/init`, `POST /v1/consent/state`,
 * `POST /v1/consent/commands` and `POST /v1/consent/impressions` (plus
 * `/v1/consent/manifest` and `/v1/consent/wording` in manifest mode).
 */

import type {
	V3CommandBatch,
	V3CommandsResponse,
	V3ImpressionRequest,
	V3InitOutput,
	V3InitQuery,
	V3State,
	V3StateRequest,
} from '@inth/sdk-schema/v3';
import {
	isV3InitBody,
	parseV3CommandsResponseWire as parseV3CommandsResponse,
	parseV3InitOutputWire as parseV3InitOutput,
	parseV3StateResponseWire as parseV3StateResponse,
	V3_ROUTES,
} from '@inth/sdk-schema/v3-wire';

import { identifyInit, inthVersionHeaders } from '../libs/inth-version-header';
import type { InitMode } from '../libs/inth-version-header';
import { trimTrailingSlash } from '../libs/trim-slash';
import { readRequestError } from './consent-request-error';

export { ConsentRequestError } from './consent-request-error';

/** `/v1/consent/init` answered a body that is not wire schema 3. */
export class UnsupportedInitSchemaError extends Error {
	constructor() {
		super('/v1/consent/init answered a body that is not schema 3');
		this.name = 'UnsupportedInitSchemaError';
	}
}

export const TEST_CONTEXT_HEADER = 'x-inth-test-context';

/**
 * An `/init` body, or a view a manifest table built locally (carrying its
 * optional `validUntil`, after which every gate closes until a new view).
 */
export type V2View = V3InitOutput & {
	/** A view a manifest table built: the table's `validUntil` (`null` when unbounded). */
	validUntil?: string | null;
};

export interface V2Transport {
	init: (query: V3InitQuery) => Promise<V2View>;
	state: (body: V3StateRequest) => Promise<V3State>;
	commands: (batch: V3CommandBatch) => Promise<V3CommandsResponse>;
	/** Best-effort first-layer experiment impression (`POST /v1/consent/impressions`). */
	impressions?: (body: V3ImpressionRequest) => Promise<void>;
	/** Drops any cached manifest so the next `init` reads the current release. */
	invalidate?: () => void;
	/**
	 * Overrides the territory used by hosted, manifest and testing transports on
	 * subsequent `init()` calls. Passing `undefined` restores the transport's
	 * configured territory.
	 */
	setTerritory?: (territory: string | null | undefined) => void;
}

export type FetchLike = (
	input: string,
	init?: {
		method?: string;
		headers?: Record<string, string>;
		body?: string;
		keepalive?: boolean;
		credentials?: 'omit' | 'include' | 'same-origin';
		signal?: AbortSignal;
	}
) => Promise<{
	ok: boolean;
	status: number;
	headers?: { get: (name: string) => string | null };
	json: () => Promise<unknown>;
}>;

export interface V2TransportOptions {
	/**
	 * Package and mode of the adapter that started this init.
	 * @internal
	 */
	sdkPackage?: string;
	/**
	 * For adapters released separately from the web SDK.
	 * @internal
	 */
	sdkVersion?: string;
	/** @internal */
	sdkMode?: InitMode;
	backendURL: string;
	/**
	 * Base URL for `GET /v1/consent/init` when it differs from `backendURL`
	 * (for example a same-origin consent route prefix while writes go to the
	 * backend). Defaults to `backendURL`.
	 */
	initBaseURL?: string;
	/**
	 * Extra headers sent only on `GET /v1/consent/init` (for example explicit
	 * territory headers forwarded to a same-origin consent route).
	 */
	initHeaders?: Record<string, string>;
	fetch?: FetchLike;
	/** Signed test context; sent on `/init` and `/state` (api.md §3.8). */
	testContext?: string | null;
	/** Extra headers (for example `Accept-Language` on the server). */
	headers?: Record<string, string>;
	/**
	 * Explicit URL for init instead of `${backendURL}/v1/consent/init`.
	 * `/state`, `/commands` and `/impressions` still go to `backendURL`.
	 */
	initUrl?: string;
}

/** The schema-3 route paths. */
export const V2_ROUTES = V3_ROUTES;

const IMPRESSION_TIMEOUT_MS = 3000;
/**
 * A state read that has not answered by now counts as failed. A banner waits
 * for the first one, so it must end; three seconds is what an impression
 * gets, and far above an answering backend.
 */
const STATE_TIMEOUT_MS = 3000;
/**
 * `/init` and `/commands` that have not answered by now count as failed.
 * A batch holds the sender lock, shared by every tab, for its whole request,
 * and its retry resends the same idempotency keys; ten seconds is the sender
 * lease and the most the hosted consent route takes to answer.
 */
const REQUEST_TIMEOUT_MS = 10_000;

const timeoutError = (): Error => {
	const error = new Error('The request timed out');
	error.name = 'TimeoutError';
	return error;
};

/**
 * Runs `request` with a signal that aborts after `ms`, and fails then even
 * when the fetch ignores the signal.
 */
const withTimeout = async function withTimeout<T>(
	ms: number,
	request: (signal: AbortSignal | undefined) => Promise<T>
): Promise<T> {
	const controller =
		typeof AbortController === 'undefined' ? null : new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			const error = timeoutError();
			controller?.abort(error);
			reject(error);
		}, ms);
	});
	try {
		return await Promise.race([request(controller?.signal), expired]);
	} finally {
		clearTimeout(timer);
	}
};

const query = function query(
	params: V3InitQuery,
	territory?: string | null
): string {
	const search = new URLSearchParams();
	if (params.b) {
		search.set('b', params.b);
	}
	if (params.age) {
		search.set('age', params.age);
	}
	if (params.lang) {
		search.set('lang', params.lang);
	}
	if (territory) {
		const [country, region] = territory.split('-', 2);
		if (country) {
			search.set('country', country);
		}
		if (region) {
			search.set('region', region);
		}
	}
	return search.toString();
};

export const createV2Transport = function createV2Transport(
	options: V2TransportOptions
): V2Transport {
	let territory: string | null | undefined;
	const base = trimTrailingSlash(options.backendURL);
	const initEndpoint =
		options.initUrl ??
		`${trimTrailingSlash(options.initBaseURL ?? options.backendURL)}${V3_ROUTES.init}`;
	const initUrlFor = (qs: string): string => {
		if (!qs) {
			return initEndpoint;
		}
		return `${initEndpoint}${initEndpoint.includes('?') ? '&' : '?'}${qs}`;
	};
	const doFetch: FetchLike =
		options.fetch ?? ((input, init) => fetch(input, init) as never);
	const testHeaders: Record<string, string> = options.testContext
		? { [TEST_CONTEXT_HEADER]: options.testContext }
		: {};
	const versionHeaders = inthVersionHeaders();
	const json = { 'content-type': 'application/json' };
	return {
		commands: (batch) =>
			withTimeout(REQUEST_TIMEOUT_MS, async (signal) => {
				const response = await doFetch(`${base}${V3_ROUTES.commands}`, {
					body: JSON.stringify(batch),
					credentials: 'same-origin',
					headers: { ...versionHeaders, ...options.headers, ...json },
					keepalive: true,
					method: 'POST',
					signal,
				});
				if (!response.ok) {
					throw await readRequestError(response);
				}
				return parseV3CommandsResponse(await response.json());
			}),
		impressions: (body) =>
			withTimeout(IMPRESSION_TIMEOUT_MS, async (signal) => {
				const response = await doFetch(`${base}${V3_ROUTES.impressions}`, {
					body: JSON.stringify(body),
					credentials: 'same-origin',
					headers: { ...versionHeaders, ...options.headers, ...json },
					keepalive: true,
					method: 'POST',
					signal,
				});
				if (!response.ok) {
					throw await readRequestError(response);
				}
			}),
		init: (params) =>
			withTimeout(REQUEST_TIMEOUT_MS, async (signal) => {
				const qs = query(params, territory);
				const { url, headers } = identifyInit(
					initUrlFor(qs),
					options.sdkPackage,
					options.sdkMode ??
						(options.initBaseURL === undefined ? undefined : 'proxy'),
					options.sdkVersion
				);
				const response = await doFetch(url, {
					credentials: 'same-origin',
					headers: {
						...headers,
						...options.headers,
						...options.initHeaders,
						...testHeaders,
					},
					method: 'GET',
					signal,
				});
				if (!response.ok) {
					throw await readRequestError(response);
				}
				const body = await response.json();
				if (!isV3InitBody(body)) {
					throw new UnsupportedInitSchemaError();
				}
				return parseV3InitOutput(body);
			}),
		setTerritory(next) {
			territory = next;
		},
		state: (body) =>
			withTimeout(STATE_TIMEOUT_MS, async (signal) => {
				const response = await doFetch(`${base}${V3_ROUTES.state}`, {
					body: JSON.stringify(body),
					credentials: 'same-origin',
					headers: {
						...versionHeaders,
						...options.headers,
						...testHeaders,
						...json,
					},
					method: 'POST',
					signal,
				});
				if (!response.ok) {
					throw await readRequestError(response);
				}
				return parseV3StateResponse(await response.json()).state;
			}),
	};
};

/**
 * A transport that calls `load` on its first request and forwards every
 * request to the transport it returns. Behind an `import()`, it keeps a
 * transport an app picks at run time, such as the testing transport for a
 * serialized `{ type: 'testing' }` mode, out of the app's first-load
 * bundle.
 *
 * @internal
 */
export const lazyTransport = function lazyTransport(
	load: () => Promise<V2Transport>
): V2Transport {
	let loaded: Promise<V2Transport> | undefined;
	let resolved: V2Transport | undefined;
	let pendingTerritory: { value: string | null | undefined } | undefined;
	let pendingInvalidate = false;
	const delegate = (): Promise<V2Transport> => {
		if (!loaded) {
			loaded = (async () => {
				try {
					const transport = await load();
					resolved = transport;
					if (pendingTerritory !== undefined) {
						transport.setTerritory?.(pendingTerritory.value);
						pendingTerritory = undefined;
					}
					if (pendingInvalidate) {
						transport.invalidate?.();
						pendingInvalidate = false;
					}
					return transport;
				} catch (error) {
					loaded = undefined;
					throw error;
				}
			})();
		}
		return loaded;
	};
	return {
		async commands(batch) {
			return await (await delegate()).commands(batch);
		},
		async impressions(body) {
			const transport = await delegate();
			if (transport.impressions) {
				await transport.impressions(body);
			}
		},
		async init(initQuery) {
			return await (await delegate()).init(initQuery);
		},
		invalidate() {
			if (resolved) {
				resolved.invalidate?.();
			} else if (loaded) {
				pendingInvalidate = true;
			}
		},
		setTerritory(territory) {
			if (resolved) {
				resolved.setTerritory?.(territory);
			} else {
				pendingTerritory = { value: territory };
			}
		},
		async state(body) {
			return await (await delegate()).state(body);
		},
	};
};
