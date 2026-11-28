/**
 * `@inth/vue/testing` — render the banner and the consent flow in tests
 * with no backend.
 *
 * Pass `testing()` as the plugin's `mode`, or as `inth.mode` in
 * `nuxt.config.ts`. It needs no `projectUrl`. It resolves default policies
 * locally in memory through `createSessionTestingTransport` and sends
 * nothing; pass `territory` (or `country` / `region`, or set
 * `overrides.country` and `overrides.region`) to pick the place:
 *
 * - `DE`, any other EEA country, `GB`, or no country: the opt-in banner.
 * - `DE` with `iab` configured, or `testing({ iab: true })`: the
 *   IAB TCF banner.
 * - `US-CA` (or `country: 'US', region: 'CA'`): opt-out, with no automatic
 *   banner.
 * - `JP`: no banner.
 *
 * It throws in production builds. To keep consent out of the way in an
 * app's own tests instead, set `enabled: false`.
 *
 * @example
 * ```ts
 * import { inth } from '@inth/vue/vue-plugin';
 * import { testing } from '@inth/vue/testing';
 *
 * app.use(inth, {
 *   overrides: { country: 'DE' },
 *   mode: testing(),
 * });
 * ```
 *
 * @packageDocumentation
 */
import type { RuntimeContract } from '@inth/sdk/runtime';
import { policyPacks } from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';

export type { SessionTestingTransportOptions } from '@inth/sdk/testing';

/** Options accepted by {@link testing}. */
export interface TestingModeOptions extends SessionTestingTransportOptions {
	/** Two-letter country code shorthand (combined with `region` into `territory`). */
	country?: string;
	/** Region / subdivision shorthand (combined with `country` into `territory`). */
	region?: string;
}

/** Dynamic runtime inputs handed to a testing contract factory. @internal */
export interface TestingContractContext {
	/** Reads the current territory override, when `testing()` did not pin one. */
	getTerritory?: () => string | null | undefined;
	/** Whether the host enabled IAB when `testing()` did not set `iab`. */
	iab?: boolean;
	/** Custom session options merged into `policyPacks(...)`. */
	onIdentityTokenExpired?: Parameters<
		typeof policyPacks
	>[0] extends infer Options
		? Options extends { onIdentityTokenExpired?: infer Fn }
			? Fn
			: never
		: never;
}

/**
 * Serializable testing mode descriptor returned by {@link testing}.
 *
 * Carries plain JSON fields so `nuxt.config.ts` can pass it through public
 * runtime config; attaches a non-enumerable `sessionContract` builder for
 * plain Vue apps so apps that do not import `@inth/vue/testing` never bundle
 * the in-memory testing transport.
 */
export interface ConsentTesting extends SessionTestingTransportOptions {
	readonly type: 'testing';
	readonly sessionContract?: (
		context?: TestingContractContext
	) => RuntimeContract;
}

/**
 * Builds the in-memory policies session contract for a {@link ConsentTesting}
 * descriptor. Used by `@inth/vue`'s `testing()` and by the Nuxt client engine
 * after the descriptor crosses runtime config as JSON.
 *
 * @internal
 */
export const createTestingSessionContract =
	function createTestingSessionContract(
		options: SessionTestingTransportOptions,
		context: TestingContractContext = {}
	): RuntimeContract {
		if (typeof window !== 'undefined') {
			assertNotProduction('@inth/vue/testing');
		}
		const pinnedTerritory = options.territory;
		const transportOptions: SessionTestingTransportOptions = {
			iab: options.iab ?? context.iab,
			now: options.now,
			presentation: options.presentation,
			purposes: options.purposes,
			get territory(): string | null | undefined {
				return context.getTerritory?.() ?? pinnedTerritory;
			},
		};
		const packOptions: Parameters<typeof policyPacks>[0] = {
			transport: createSessionTestingTransport(transportOptions),
		};
		if (context.onIdentityTokenExpired) {
			packOptions.onIdentityTokenExpired = context.onIdentityTokenExpired;
		}
		return policyPacks(packOptions);
	};

/**
 * A `mode` for tests that resolves default policies locally in memory and
 * makes no network requests. It serializes as plain data, so
 * `nuxt.config.ts` can carry it to the browser.
 *
 * @param options - Territory (`territory`, or `country`/`region`), `iab`, `purposes` and `now`.
 * @returns The value for `mode`.
 * @throws {Error} When the transport is built in a production build.
 */
export const testing = function testing(
	options: TestingModeOptions = {}
): ConsentTesting {
	const territory =
		options.territory === undefined
			? territoryOf(options.country, options.region)
			: options.territory;
	const mode: ConsentTesting = { type: 'testing' };
	if (options.iab !== undefined) {
		mode.iab = options.iab;
	}
	if (options.presentation !== undefined) {
		mode.presentation = options.presentation;
	}
	if (options.purposes !== undefined) {
		mode.purposes = options.purposes;
	}
	if (territory !== null && territory !== undefined) {
		mode.territory = territory;
	}
	Object.defineProperty(mode, 'sessionContract', {
		configurable: false,
		enumerable: false,
		value: (context?: TestingContractContext) =>
			createTestingSessionContract(
				{
					iab: options.iab,
					now: options.now,
					purposes: options.purposes,
					territory,
				},
				context
			),
		writable: false,
	});
	return mode;
};
