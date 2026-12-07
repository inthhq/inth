/**
 * Schema-3 consent backend fixture for the SvelteKit browser bench (server only).
 *
 * Delegates to the shared `@inth/benchmarking/bench-consent-fixture` so every
 * schema-3 route (`/v1/consent/{manifest,wording,init,state,commands,impressions}`)
 * matches the platform default-project fixture, counts executions, and honors
 * `INTH_BENCH_BACKEND_LATENCY_MS`.
 */
import { createBenchConsentFixture } from '@inth/benchmarking/bench-consent-fixture';
import type {
	BenchConsentFixtureCounts,
	BenchConsentFixtureEndpoint,
} from '@inth/benchmarking/bench-consent-fixture';

export type { BenchConsentFixtureCounts, BenchConsentFixtureEndpoint };

const fixture = createBenchConsentFixture({
	counterKey: '__inthSvelteKitBenchFixtureCounts',
});

export const applyBenchConsentLatency = fixture.applyLatency;
export const getBenchConsentFixtureCounts = fixture.getCounts;
export const handleBenchConsentRequest = fixture.handleRequest;
export const recordBenchConsentFixtureExecution = fixture.recordExecution;
export const resetBenchConsentFixtureCounts = fixture.resetCounts;
