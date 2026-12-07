/**
 * `@inth/nextjs/testing` — run the policies consent flow in tests with no
 * backend.
 *
 * Set `mode: testing()` in `inth.config.ts`, or pass it as
 * `InthProvider`'s `options.mode`. It needs no `projectUrl`. Plain serializable
 * data so it crosses the Server Component / Client Component boundary; the
 * browser builds the in-memory `createSessionTestingTransport` and throws in
 * production builds.
 *
 * @packageDocumentation
 */
import { territoryOf } from '@inth/sdk/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';

/** Options accepted by {@link testing}. */
export interface TestingModeOptions extends SessionTestingTransportOptions {
	/** Two-letter country code (such as `'DE'`, `'US'`, `'JP'`). */
	country?: string;
	/** Optional subdivision code (such as `'CA'` with `country: 'US'`). */
	region?: string;
}

/** Serializable testing mode descriptor consumed by `InthProvider` and `defineConsentConfig`. */
export interface TestingMode extends TestingModeOptions {
	readonly type: 'testing';
}

/**
 * A `mode` for tests that resolves default policies locally in memory and
 * makes no network requests. Plain data, so it crosses from the server to the
 * browser. Throws in production builds.
 */
export const testing = function testing(
	options: TestingModeOptions = {}
): TestingMode {
	const territory =
		options.territory ?? territoryOf(options.country, options.region);
	return territory === null
		? { ...options, type: 'testing' }
		: { ...options, territory, type: 'testing' };
};
