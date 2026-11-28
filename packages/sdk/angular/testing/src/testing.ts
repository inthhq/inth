import type {
	AngularTestingMode,
	AngularTestingModeOptions,
} from '@inth/angular';
import { policyPacks } from '@inth/sdk/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk/testing';

export type {
	AngularTestingMode as ConsentTesting,
	AngularTestingModeOptions as TestingModeOptions,
};

/**
 * A `mode` for `provideInth()` in tests. It needs no `projectUrl`. It
 * resolves default policies in memory using the policies session engine
 * (`createSessionTestingTransport`) and makes no network requests. Pick a
 * place via `territory`, `country`/`region`, or `overrides`:
 *
 * - `DE`, any other EEA country, `GB`, or no country: the opt-in banner.
 * - `DE` with `iab` configured, or `testing({ iab: true })`: the IAB TCF banner.
 * - `US-CA` (or `country: 'US', region: 'CA'`): opt-out, with a persistent
 *   "Your Privacy Choices" link and no automatic choice banner.
 * - `JP`: exempt, no banner.
 *
 * It throws in production builds. To keep consent out of the way in an
 * app's own tests instead, set `enabled: false`.
 *
 * @param options - `territory`, `country`/`region`, `iab`, `purposes`, `now`.
 * @returns The value for `provideInth()`'s `mode`.
 * @throws {Error} When built in a production build.
 * @example
 * ```ts
 * import { provideInth } from '@inth/angular';
 * import { testing } from '@inth/angular/testing';
 *
 * TestBed.configureTestingModule({
 *   providers: [
 *     provideInth({ mode: testing({ territory: 'DE' }) }),
 *   ],
 * });
 * ```
 */
export const testing = function testing(
	options: AngularTestingModeOptions = {}
): AngularTestingMode {
	const explicitTerritory =
		options.territory === undefined
			? territoryOf(options.country, options.region)
			: options.territory;
	const result: AngularTestingMode = {
		...options,
		sessionContract: (context = {}) => {
			if (typeof window !== 'undefined') {
				assertNotProduction('@inth/angular/testing');
			}
			const territory =
				explicitTerritory === null
					? territoryOf(context.overrides?.country, context.overrides?.region)
					: explicitTerritory;
			const iab = options.iab ?? context.iab ?? false;
			const transport = createSessionTestingTransport({
				iab,
				now: options.now,
				presentation: options.presentation,
				purposes: options.purposes,
				territory,
			});
			const policyOptions: Parameters<typeof policyPacks>[0] & {
				transport: typeof transport;
			} = {
				transport,
			};
			if (context.persistence === false) {
				policyOptions.cookie = null;
				policyOptions.indexedDB = null;
				policyOptions.locks = null;
				policyOptions.storage = null;
			}
			if (context.v3StorageKey) {
				policyOptions.v3StorageKey = context.v3StorageKey;
			}
			return policyPacks(policyOptions);
		},
		type: 'testing',
	};
	if (explicitTerritory !== null) {
		result.territory = explicitTerritory;
	}
	return result;
};
