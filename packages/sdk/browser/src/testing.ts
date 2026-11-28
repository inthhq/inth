/**
 * `@inth/sdk-browser/testing` — run the policies consent flow in tests with no
 * backend. Throws in production builds.
 *
 * @packageDocumentation
 */
import { policyPacks } from '@inth/sdk-core/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk-core/testing';
import type { SessionTestingTransportOptions } from '@inth/sdk-core/testing';

export type { SessionTestingTransportOptions as TestingModeOptions } from '@inth/sdk-core/testing';

/** Testing mode descriptor returned by {@link testing}. */
export interface BrowserTestingMode extends SessionTestingTransportOptions {
	readonly type: 'testing';
	readonly sessionContract: () => ReturnType<typeof policyPacks>;
}

/**
 * A `mode` for tests that resolves default policies locally in memory and makes
 * no network requests. Throws in production builds.
 */
export const testing = function testing(
	options: SessionTestingTransportOptions & {
		country?: string;
		region?: string;
	} = {}
): BrowserTestingMode {
	const territory =
		options.territory ?? territoryOf(options.country, options.region);
	return {
		...options,
		sessionContract: () => {
			if (typeof window !== 'undefined') {
				assertNotProduction('@inth/sdk/testing');
			}
			return policyPacks({
				transport: createSessionTestingTransport({
					iab: options.iab,
					now: options.now,
					presentation: options.presentation,
					territory,
				}),
			});
		},
		territory,
		type: 'testing',
	};
};
