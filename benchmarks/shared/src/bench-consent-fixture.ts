import { setTimeout as sleep } from 'node:timers/promises';

import {
	buildInitResponse,
	buildManifestResponse,
	handleFixtureRequest,
} from '../../../internals/next-compat/shared/src/fixture/index';

export type BenchConsentFixtureEndpoint = 'init' | 'manifest' | 'subjects';

export type BenchConsentFixtureCounts = Record<
	BenchConsentFixtureEndpoint,
	number
>;

export interface BenchConsentFixtureOptions {
	counterKey: string;
	log?: boolean;
}

export interface BenchConsentFixture {
	applyLatency: () => Promise<void>;
	getCounts: () => BenchConsentFixtureCounts;
	handleRequest: (
		request: Request,
		segments: readonly string[]
	) => Promise<Response>;
	recordExecution: (endpoint: BenchConsentFixtureEndpoint) => void;
	resetCounts: () => BenchConsentFixtureCounts;
}

const applyBenchConsentLatency = async function applyBenchConsentLatency() {
	const latencyMs = Number(process.env.INTH_BENCH_BACKEND_LATENCY_MS ?? '0');
	if (Number.isFinite(latencyMs) && latencyMs > 0) {
		await sleep(latencyMs);
	}
};

const endpointFor = function endpointFor(
	method: string,
	path: string
): BenchConsentFixtureEndpoint | null {
	if (method === 'GET' && path === 'v1/consent/manifest') {
		return 'manifest';
	}
	if (method === 'GET' && path === 'v1/consent/init') {
		return 'init';
	}
	if (
		method === 'POST' &&
		(path === 'v1/consent/commands' || path === 'v1/consent/records')
	) {
		return 'subjects';
	}
	return null;
};

/**
 * Shared schema-3 `/api/bench-consent` fixture backed by
 * `internals/next-compat/shared/src/fixture`. Tracks per-endpoint execution
 * counts (counting `/v1/consent/commands` and legacy `/v1/consent/records`
 * under `subjects`) and honors `INTH_BENCH_BACKEND_LATENCY_MS`.
 */
export const createBenchConsentFixture = function createBenchConsentFixture(
	options: BenchConsentFixtureOptions
): BenchConsentFixture {
	const store = globalThis as unknown as Record<
		string,
		BenchConsentFixtureCounts | undefined
	>;

	const getMutableCounts = (): BenchConsentFixtureCounts => {
		store[options.counterKey] ??= {
			init: 0,
			manifest: 0,
			subjects: 0,
		};
		return store[options.counterKey] as BenchConsentFixtureCounts;
	};

	const recordExecution = (endpoint: BenchConsentFixtureEndpoint): void => {
		const counts = getMutableCounts();
		counts[endpoint] += 1;
		if (options.log) {
			console.log(`[inth-bench-fixture] ${endpoint} count=${counts[endpoint]}`);
		}
	};

	const getCounts = (): BenchConsentFixtureCounts => ({
		...getMutableCounts(),
	});

	const resetCounts = (): BenchConsentFixtureCounts => {
		const counts = getMutableCounts();
		counts.init = 0;
		counts.manifest = 0;
		counts.subjects = 0;
		return getCounts();
	};

	const handleRequest = async (
		request: Request,
		rawSegments: readonly string[]
	): Promise<Response> => {
		const segments = rawSegments.filter(Boolean);
		const path = segments.join('/');
		const endpoint = endpointFor(request.method.toUpperCase(), path);
		if (endpoint) {
			recordExecution(endpoint);
		}
		await applyBenchConsentLatency();
		const response = await handleFixtureRequest(request, segments);
		if (endpoint === 'manifest' && response.ok) {
			// Give browsers a fresh `max-age` so Chromium does not trigger a
			// background `stale-while-revalidate` revalidation immediately on
			// repeat visits (which keeps Playwright `networkidle` pending).
			const headers = new Headers(response.headers);
			headers.set(
				'cache-control',
				'public, max-age=60, s-maxage=300, stale-while-revalidate=86400'
			);
			return new Response(response.body, {
				headers,
				status: response.status,
				statusText: response.statusText,
			});
		}
		return response;
	};

	return {
		applyLatency: applyBenchConsentLatency,
		getCounts,
		handleRequest,
		recordExecution,
		resetCounts,
	};
};

export { buildInitResponse, buildManifestResponse };
