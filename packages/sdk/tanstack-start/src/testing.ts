/**
 * `@inth/tanstack-start/testing` — run the policies consent flow in tests with
 * no backend. Plain serializable data so it crosses the server/browser boundary.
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

/** Serializable testing mode descriptor consumed by `resolveConsent` and `InthProvider`. */
export interface TestingMode extends TestingModeOptions {
	readonly type: 'testing';
}

/**
 * A `mode` for tests that resolves default policies locally in memory and
 * makes no network requests. Throws in production builds.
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
