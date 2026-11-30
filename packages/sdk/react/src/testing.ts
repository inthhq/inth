/**
 * `@inth/react/testing` — render the banner and the consent flow in tests
 * with no backend, backed by the in-memory policies session transport
 * (`createSessionTestingTransport`).
 *
 * Pass `testing()` as the provider's `mode`; it needs no `projectUrl`. Set
 * `testing({ country: 'DE' })`, `testing({ territory: 'US-CA' })`, or
 * `overrides.country` / `overrides.region` on `InthProvider` to pick the
 * territory:
 *
 * - `DE`, any other EEA country, `GB`, or no country: the opt-in banner.
 * - `DE` with `testing({ iab: true })` and `IABProvider` in the tree: the
 *   IAB TCF banner.
 * - `US` with region `CA` (or `territory: 'US-CA'`): opt-out, with
 *   "Your Privacy Choices" right link and no automatic banner.
 * - `JP`: no banner.
 *
 * Throws in production builds. To keep consent out of the way in an app's
 * own tests instead, set `enabled: false`.
 *
 * @example
 * ```tsx
 * import { ConsentBanner, InthProvider } from '@inth/react';
 * import { testing } from '@inth/react/testing';
 *
 * <InthProvider
 *   options={{ overrides: { country: 'DE' }, mode: testing() }}
 * >
 *   <ConsentBanner />
 * </InthProvider>;
 * ```
 *
 * @packageDocumentation
 */
import type { KernelOverrides } from '@inth/sdk/engine';
import type { RuntimeContract } from '@inth/sdk/runtime';
import { policyPacks } from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';

/** Options accepted by {@link testing}. */
export interface TestingModeOptions extends SessionTestingTransportOptions {
	/** Two-letter country code (such as `'DE'`, `'US'`, `'JP'`). */
	country?: string;
	/** Optional subdivision code (such as `'CA'` with `country: 'US'`). */
	region?: string;
}

/** Testing mode descriptor returned by {@link testing}. */
export interface ReactTestingMode extends TestingModeOptions {
	readonly type: 'testing';
	/** Builds the in-memory policies session contract for a provider mount. */
	readonly sessionContract: (overrides?: KernelOverrides) => RuntimeContract;
}

/** Alias kept for consumers typing the return value of `testing()`. */
export type ConsentTesting = ReactTestingMode;

/**
 * Build a policies session contract from testing mode data, throwing in
 * production builds. Used both by {@link testing} and when a serializable
 * `{ type: 'testing', ... }` crosses a server/client boundary.
 *
 * @internal
 */
export const createTestingSessionContract =
	function createTestingSessionContract(
		entry: string,
		options: TestingModeOptions = {},
		overrides?: KernelOverrides
	): RuntimeContract {
		if (typeof window !== 'undefined') {
			assertNotProduction(entry);
		}
		const territory =
			options.territory ??
			territoryOf(options.country, options.region) ??
			territoryOf(overrides?.country, overrides?.region);
		return policyPacks({
			transport: createSessionTestingTransport({
				iab: options.iab,
				now: options.now,
				presentation: options.presentation,
				purposes: options.purposes,
				territory,
			}),
		});
	};

/**
 * A `mode` for tests that resolves default policies locally in memory and
 * makes no network requests. Throws in production builds.
 */
export const testing = function testing(
	options: TestingModeOptions = {}
): ReactTestingMode {
	const explicitTerritory =
		options.territory ?? territoryOf(options.country, options.region);
	return {
		...options,
		sessionContract: (overrides?: KernelOverrides) =>
			createTestingSessionContract(
				'@inth/react/testing',
				{
					...options,
					territory:
						explicitTerritory ??
						territoryOf(overrides?.country, overrides?.region),
				},
				overrides
			),
		territory: explicitTerritory,
		type: 'testing',
	};
};
