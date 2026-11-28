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
		options.territory !== undefined
			? options.territory
			: territoryOf(options.country, options.region);
	return {
		...options,
		sessionContract: (context = {}) => {
			if (typeof window !== 'undefined') {
				assertNotProduction('@inth/angular/testing');
			}
			const territory =
				explicitTerritory !== null
					? explicitTerritory
					: territoryOf(context.overrides?.country, context.overrides?.region);
			const iab = options.iab ?? context.iab ?? false;
			return policyPacks({
				...(context.persistence === false
					? { cookie: null, indexedDB: null, locks: null, storage: null }
					: {}),
				...(context.v3StorageKey ? { v3StorageKey: context.v3StorageKey } : {}),
				transport: createSessionTestingTransport({
					iab,
					now: options.now,
					presentation: options.presentation,
					purposes: options.purposes,
					territory,
				}),
			});
		},
		...(explicitTerritory !== null ? { territory: explicitTerritory } : {}),
		type: 'testing',
	};
};
