/**
 * `@inth/svelte/testing` — render the banner and the consent flow in tests
 * with no backend.
 *
 * Pass `testing()` as `<InthProvider mode>`, or as `inthHandle({ mode })` in
 * SvelteKit. It needs no `projectUrl`. It resolves default policies in memory
 * on the policies session and sends nothing; pass `territory` (or `country` /
 * `region`, or `overrides.country` / `overrides.region` on the provider) to
 * pick the policy:
 *
 * - `DE`, any other EEA country, `GB`, or omitted: the opt-in banner.
 * - `DE` with `iab: true` (and `iab` configured on the provider): the IAB TCF
 *   banner.
 * - `US-CA` (or `country: 'US', region: 'CA'`): opt-out, with persistent
 *   privacy choices link.
 * - `JP`: no banner.
 *
 * It throws in production builds. To keep consent out of the way in an app's
 * own tests instead, set `enabled: false`.
 *
 * @example
 * ```svelte
 * <script lang="ts">
 *   import { ConsentBanner, InthProvider } from '@inth/svelte';
 *   import { testing } from '@inth/svelte/testing';
 * </script>
 *
 * <InthProvider overrides={{ country: 'DE' }} mode={testing()}>
 *   <ConsentBanner />
 * </InthProvider>
 * ```
 *
 * @packageDocumentation
 */
import type { KernelOverrides } from '@inth/sdk/engine';
import type { RuntimeContract } from '@inth/sdk/runtime';
import { policyPacks } from '@inth/sdk/session';
import type { V2Transport } from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';

/** Options for {@link testing}. */
export interface TestingModeOptions extends SessionTestingTransportOptions {
	/** Country code (such as `'DE'`, `'US'`, `'JP'`), combined with `region`. */
	country?: string;
	/** Subdivision code (such as `'CA'`), combined with `country`. */
	region?: string;
}

/** Testing mode descriptor returned by {@link testing}. */
export interface SvelteTestingMode extends TestingModeOptions {
	readonly type: 'testing';
	/**
	 * Builds the in-memory session contract for this mode. Non-enumerable so
	 * the descriptor serializes as plain data across SvelteKit `loadConsent`.
	 *
	 * @internal
	 */
	readonly sessionContract?: (overrides?: KernelOverrides) => RuntimeContract;
}

/** Alias kept for callers typing the return value of {@link testing}. */
export type ConsentTesting = SvelteTestingMode;

/**
 * Builds the in-memory session transport from a plain testing mode
 * descriptor, throwing in production builds. `selected-mode.ts` loads it
 * with `import()` for a descriptor serialized from SvelteKit `loadConsent`,
 * so production bundles never include it.
 *
 * @internal
 */
export const transportForTesting = function transportForTesting(
	options: TestingModeOptions = {}
): V2Transport {
	if (typeof window !== 'undefined') {
		assertNotProduction('@inth/svelte/testing');
	}
	const territory =
		options.territory === undefined
			? territoryOf(options.country, options.region)
			: options.territory;
	return createSessionTestingTransport({
		iab: options.iab,
		now: options.now,
		presentation: options.presentation,
		purposes: options.purposes,
		territory,
	});
};

/**
 * Builds the in-memory policies session contract from a plain testing mode
 * descriptor.
 *
 * @internal
 */
export const sessionContractForTesting = function sessionContractForTesting(
	options: TestingModeOptions = {},
	_overrides?: KernelOverrides
): RuntimeContract {
	return policyPacks({ transport: transportForTesting(options) });
};

/**
 * A `mode` for tests that resolves default policies locally in memory on the
 * policies session and makes no network requests. It serializes as plain data,
 * so `inthHandle()` can carry it to the browser.
 *
 * @param options - Territory (`territory` or `country`/`region`), `iab`, `purposes`, and clock (`now`).
 * @returns The value for `mode`.
 * @throws {Error} When started in a production build.
 */
export const testing = function testing(
	options: TestingModeOptions = {}
): SvelteTestingMode {
	const territory =
		options.territory === undefined
			? territoryOf(options.country, options.region)
			: options.territory;
	const mode: {
		-readonly [K in keyof SvelteTestingMode]: SvelteTestingMode[K];
	} = { type: 'testing' };
	if (options.country !== undefined) {
		mode.country = options.country;
	}
	if (options.iab !== undefined) {
		mode.iab = options.iab;
	}
	if (options.now !== undefined) {
		mode.now = options.now;
	}
	if (options.presentation !== undefined) {
		mode.presentation = options.presentation;
	}
	if (options.purposes !== undefined) {
		mode.purposes = options.purposes;
	}
	if (options.region !== undefined) {
		mode.region = options.region;
	}
	if (territory !== null) {
		mode.territory = territory;
	}
	Object.defineProperty(mode, 'sessionContract', {
		configurable: true,
		enumerable: false,
		value: () => sessionContractForTesting(options),
	});
	return mode;
};
