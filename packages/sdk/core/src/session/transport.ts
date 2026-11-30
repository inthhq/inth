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
	parseV3CommandsResponse,
	parseV3InitOutput,
	parseV3StateResponse,
	V3_ROUTES,
} from '@inth/sdk-schema/v3';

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
	json: () => Promise<unknown>;
}>;

export interface V2TransportOptions {
	backendURL: string;
	fetch?: FetchLike;
	/** Signed test context; sent on `/init` and `/state` (api.md §3.8). */
	testContext?: string | null;
	/** Extra headers (for example `Accept-Language` on the server). */
	headers?: Record<string, string>;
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

const timeoutSignal = (ms: number): AbortSignal | undefined =>
	typeof AbortSignal !== 'undefined' &&
	typeof AbortSignal.timeout === 'function'
		? AbortSignal.timeout(ms)
		: undefined;

const query = function query(params: V3InitQuery): string {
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
	return search.toString();
};

export const createV2Transport = function createV2Transport(
	options: V2TransportOptions
): V2Transport {
	const base = trimTrailingSlash(options.backendURL);
	const doFetch: FetchLike =
		options.fetch ?? ((input, init) => fetch(input, init) as never);
	const testHeaders: Record<string, string> = options.testContext
		? { [TEST_CONTEXT_HEADER]: options.testContext }
		: {};
	const json = { 'content-type': 'application/json' };
	return {
		async commands(batch) {
			const response = await doFetch(`${base}${V3_ROUTES.commands}`, {
				body: JSON.stringify(batch),
				credentials: 'omit',
				headers: { ...options.headers, ...json },
				keepalive: true,
				method: 'POST',
			});
			if (!response.ok) {
				throw await readRequestError(response);
			}
			return parseV3CommandsResponse(await response.json());
		},
		async impressions(body) {
			const response = await doFetch(`${base}${V3_ROUTES.impressions}`, {
				body: JSON.stringify(body),
				credentials: 'omit',
				headers: { ...options.headers, ...json },
				keepalive: true,
				method: 'POST',
				signal: timeoutSignal(IMPRESSION_TIMEOUT_MS),
			});
			if (!response.ok) {
				throw await readRequestError(response);
			}
		},
		async init(params) {
			const qs = query(params);
			const response = await doFetch(
				`${base}${V3_ROUTES.init}${qs ? `?${qs}` : ''}`,
				{
					credentials: 'omit',
					headers: { ...options.headers, ...testHeaders },
					method: 'GET',
				}
			);
			if (!response.ok) {
				throw await readRequestError(response);
			}
			const body = await response.json();
			if (!isV3InitBody(body)) {
				throw new UnsupportedInitSchemaError();
			}
			return parseV3InitOutput(body);
		},
		async state(body) {
			const response = await doFetch(`${base}${V3_ROUTES.state}`, {
				body: JSON.stringify(body),
				credentials: 'omit',
				headers: { ...options.headers, ...testHeaders, ...json },
				method: 'POST',
				signal: timeoutSignal(STATE_TIMEOUT_MS),
			});
			if (!response.ok) {
				throw await readRequestError(response);
			}
			return parseV3StateResponse(await response.json()).state;
		},
	};
};
