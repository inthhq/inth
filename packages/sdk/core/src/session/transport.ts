/**
 * Contract-2 routes (impl/sdk.md §2.3): `GET /v1/consent/init?sem=2.0`,
 * `POST /v1/consent/state` and `POST /v1/consent/commands`. The SDK calls
 * no other v2 route.
 */

import type {
	V2CommandBatch,
	V2CommandsResponse,
	V2InitOutput,
	V2InitQuery,
	V2State,
	V2StateRequest,
} from '@inth/sdk-schema/v2';
import {
	isV2InitBody,
	parseV2CommandsResponse,
	parseV2InitOutput,
	parseV2StateResponse,
} from '@inth/sdk-schema/v2';

import { V1_ROUTES, trimTrailingSlash } from '../transports/v1/v1-routes';
import { ContractOneAnswer } from './contract-one-answer';
import { V2RequestError } from './v2-request-error';

export { ContractOneAnswer } from './contract-one-answer';
export { V2RequestError } from './v2-request-error';

export const TEST_CONTEXT_HEADER = 'x-inth-test-context';

/**
 * An `/init` body, or a view a transport built locally before it holds a
 * context token (manifest mode before its first write, §3.10).
 */
export type V2View = Omit<V2InitOutput, 'context'> & {
	context: V2InitOutput['context'] | null;
	/** A view a manifest table built: the table's `validUntil`, after which every gate closes until a new view. */
	validUntil?: string;
};

export interface V2Transport {
	init: (query: V2InitQuery) => Promise<V2View>;
	state: (body: V2StateRequest) => Promise<V2State>;
	commands: (batch: V2CommandBatch) => Promise<V2CommandsResponse>;
}

export type FetchLike = (
	input: string,
	init?: {
		method?: string;
		headers?: Record<string, string>;
		body?: string;
		keepalive?: boolean;
		credentials?: 'omit' | 'include' | 'same-origin';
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

/** The v2 route paths, next to the v1 ones. */
export const V2_ROUTES = {
	commands: V1_ROUTES.commands,
	context: V1_ROUTES.context,
	init: V1_ROUTES.init,
	manifest: V1_ROUTES.manifest,
	state: V1_ROUTES.state,
} as const;

const query = function query(params: V2InitQuery): string {
	const search = new URLSearchParams();
	search.set('sem', params.sem);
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

const errorCode = async function errorCode(response: {
	json: () => Promise<unknown>;
}): Promise<string | null> {
	try {
		const body = (await response.json()) as { code?: unknown };
		return typeof body?.code === 'string' ? body.code : null;
	} catch {
		return null;
	}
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
			const response = await doFetch(`${base}${V2_ROUTES.commands}`, {
				body: JSON.stringify(batch),
				credentials: 'omit',
				headers: { ...options.headers, ...json },
				keepalive: true,
				method: 'POST',
			});
			if (!response.ok) {
				throw new V2RequestError(response.status, await errorCode(response));
			}
			return parseV2CommandsResponse(await response.json());
		},
		async init(params) {
			const response = await doFetch(
				`${base}${V2_ROUTES.init}?${query(params)}`,
				{
					credentials: 'omit',
					headers: { ...options.headers, ...testHeaders },
					method: 'GET',
				}
			);
			if (!response.ok) {
				throw new V2RequestError(response.status, await errorCode(response));
			}
			const body = await response.json();
			if (!isV2InitBody(body)) {
				throw new ContractOneAnswer(body);
			}
			return parseV2InitOutput(body);
		},
		async state(body) {
			const response = await doFetch(`${base}${V2_ROUTES.state}`, {
				body: JSON.stringify(body),
				credentials: 'omit',
				headers: { ...options.headers, ...testHeaders, ...json },
				method: 'POST',
			});
			if (!response.ok) {
				throw new V2RequestError(response.status, await errorCode(response));
			}
			return parseV2StateResponse(await response.json()).state;
		},
	};
};
