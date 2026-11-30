/**
 * The one `has()` (impl/sdk.md §3.5). Under contract 2 it reads the gates
 * the session computed for the current snapshot and never re-evaluates;
 * under contract 1 it evaluates the legacy condition over category
 * permissions exactly as before.
 *
 * The contract-2 answer is registered by the kernel that makes its
 * snapshots (`./contract-two-gates`), so a contract-1 page carries no gate
 * reader.
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import { contractOneHas } from '../modules/contract-one-has';
import { contractTwoHas } from './contract-two-gates';

export type { ContractTwoHas } from './contract-two-gates';

/** `has(purpose)`, `has({ service })`, `has({ service, operation })`. */
export type HasTarget =
	| AllConsentNames
	| { service: string }
	| { service: string; operation: string };

/** @deprecated The category tree of contract 1. */
export type LegacyCondition = HasCondition<AllConsentNames>;

/** What `has` reads under contract 2. */
export interface GateSource {
	readonly contract: 2;
	readonly gates: ReadonlyMap<string, { readonly open: boolean }>;
	/**
	 * Whether the gates answer for the site's current inputs: `false` before
	 * a policy, after a failed first `/init` and while the view is for another
	 * age (§3.3). `has` then answers `false` for every target.
	 */
	readonly available: boolean;
	/** `/init`'s registration; `unknown` lets code-only services fall back (§10.5). */
	readonly registration?: 'known' | 'unknown' | 'none';
	/** Code-declared services and their purpose or category condition. */
	readonly codeServices?: Readonly<
		Record<string, HasCondition<AllConsentNames>>
	>;
	/** Code-declared legacy `vendor` slugs and their purpose or category condition. */
	readonly codeVendors?: Readonly<
		Record<string, HasCondition<AllConsentNames>>
	>;
	/** Services the visitor switched off on this device; see `ConsentSnapshot.refusedServices`. */
	readonly refusedServices?: readonly string[] | null;
	readonly warn?: (message: string) => void;
	/** The gate a purpose leaf of a category tree reads; `purpose:${purpose}` by default. */
	readonly leafKey?: (purpose: AllConsentNames) => string;
}

/**
 * `has(target)` against one snapshot. Every framework calls this, so they
 * all give one answer at one snapshot.
 *
 * @param now - Contract 1 only: the gate clock an expiry is checked at
 * (default now). Contract-2 gates carry their own deadlines.
 */
export const hasIn = function hasIn(
	input: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition,
	now?: number
): boolean {
	return input.contract === 2
		? contractTwoHas(input, target)
		: contractOneHas(input as ConsentSnapshot, target, now);
};
