/**
 * A testing mode that resolves policies in memory with no backend, for
 * benchmark pages.
 *
 * Benchmarks build and run in production, where `testing()` from a package's
 * `/testing` entry refuses to run. This builds the same in-memory policies
 * session transport (`createSessionTestingTransport`) without the production
 * guard, so a benchmark page measures the provider and its surfaces, not the
 * network.
 */
import type { ReactTestingMode } from '@inth/react';
import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport, territoryOf } from '@inth/sdk/testing';

export interface BenchPolicyRuleHint {
	id?: string;
	match?: {
		countries?: readonly string[];
		fallback?: boolean;
		isDefault?: boolean;
	};
	model?: 'opt-in' | 'opt-out' | 'iab' | 'none' | string;
	prompt?: string;
	[key: string]: unknown;
}

const inferTerritoryAndIab = function inferTerritoryAndIab(
	rules: readonly BenchPolicyRuleHint[] | undefined
): { iab: boolean; territory: string } {
	const first = rules?.[0];
	if (first?.model === 'iab') {
		return { iab: true, territory: 'DE' };
	}
	if (first?.model === 'opt-out') {
		return { iab: false, territory: 'US-CA' };
	}
	if (first?.model === 'none') {
		return { iab: false, territory: 'JP' };
	}
	return { iab: false, territory: 'DE' };
};

/**
 * The `mode` of a benchmark page.
 *
 * @param options - Optional territory / `iab` / legacy `policy` hint.
 * @returns A `ReactTestingMode` for the provider's `mode`.
 */
export const benchPolicy = function benchPolicy(
	options: {
		iab?: boolean;
		policy?: readonly BenchPolicyRuleHint[];
		territory?: string | null;
	} = {}
): ReactTestingMode {
	const inferred = inferTerritoryAndIab(options.policy);
	const iab = options.iab ?? inferred.iab;
	const explicitTerritory =
		options.territory === undefined ? inferred.territory : options.territory;
	return {
		iab,
		sessionContract: (overrides) =>
			policyPacks({
				transport: createSessionTestingTransport({
					iab,
					territory:
						explicitTerritory ??
						territoryOf(overrides?.country, overrides?.region),
				}),
			}),
		territory: explicitTerritory,
		type: 'testing',
	};
};
