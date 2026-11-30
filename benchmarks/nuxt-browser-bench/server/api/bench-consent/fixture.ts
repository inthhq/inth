import { createBenchConsentFixture } from '@inth/benchmarking/bench-consent-fixture';
import type {
	BenchConsentFixtureCounts,
	BenchConsentFixtureEndpoint,
} from '@inth/benchmarking/bench-consent-fixture';

export type { BenchConsentFixtureCounts, BenchConsentFixtureEndpoint };

const fixture = createBenchConsentFixture({
	counterKey: '__inthNuxtBenchFixtureCounts',
	log: true,
});

export const applyBenchConsentLatency = fixture.applyLatency;
export const getBenchConsentFixtureCounts = fixture.getCounts;
export const handleBenchConsentRequest = fixture.handleRequest;
export const recordBenchConsentFixtureExecution = fixture.recordExecution;
export const resetBenchConsentFixtureCounts = fixture.resetCounts;
