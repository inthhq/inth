/**
 * The global API of `inth.testing.js`: the policies session and stock UI with
 * an in-memory testing transport and no backend.
 *
 * @internal
 */
import { policyPacks } from '@inth/sdk-core/session';
import {
	assertNotProduction,
	createSessionTestingTransport,
	territoryOf,
} from '@inth/sdk-core/testing';

import type {
	ConsentClient,
	ScriptTagClientOptions,
	TestingScriptTagOptions,
} from './consent-client.model';
import { createConsentClientWith } from './create-consent-client-with';
import type { CreateConsentClientContext } from './create-consent-client-with';
import { createGlobalWith } from './create-global-with';
import type { GlobalApiBase } from './create-global-with';
import { readScriptOptions } from './script-tag-options.model';
import { testing } from './testing';

const ENTRY = '@inth/sdk/testing';

/** The global API installed by `inth.testing.js`. */
export interface TestingGlobalApi extends GlobalApiBase {
	testing: typeof testing;
	policyPacks: typeof policyPacks;
}

/**
 * A client that resolves policies locally in memory with no backend.
 *
 * @internal
 */
export const createTestingConsentClient = function createTestingConsentClient(
	options: ScriptTagClientOptions,
	context: CreateConsentClientContext
): ConsentClient {
	const testOptions = options as TestingScriptTagOptions;
	if (testOptions.projectUrl !== undefined) {
		throw new Error(
			`${ENTRY}: inth.testing.js needs no backend. Load inth.js for a page that talks to one.`
		);
	}
	if (typeof window !== 'undefined') {
		assertNotProduction(ENTRY);
	}
	const territory = territoryOf(
		options.overrides?.country,
		options.overrides?.region
	);
	const contract =
		options.contract && typeof options.contract === 'object'
			? options.contract
			: policyPacks({
					transport: createSessionTestingTransport({
						iab: Boolean(options.iab),
						purposes: options.consentCategories,
						territory,
					}),
				});
	return createConsentClientWith(
		options,
		{ contract, name: 'testing' },
		context
	);
};

/**
 * Build the global API of `inth.testing.js`.
 *
 * @internal
 */
export const createTestingGlobal = function createTestingGlobal(
	context: CreateConsentClientContext = {}
): TestingGlobalApi {
	return Object.assign(
		createGlobalWith(
			{ ...context, pkg: context.pkg ?? ENTRY },
			createTestingConsentClient,
			'testing',
			readScriptOptions
		),
		{ policyPacks, testing }
	);
};
