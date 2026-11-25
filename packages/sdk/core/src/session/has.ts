/**
 * The one `has()` (impl/sdk.md §3.5). Under contract 2 it reads the gates
 * the session computed for the current snapshot and never re-evaluates;
 * under contract 1 it evaluates the legacy condition over category
 * permissions exactly as before.
 *
 * Each contract's answer is registered by the kernel that makes its
 * snapshots, so this module imports neither the rule evaluator nor the
 * gate reader, and a page carries only the one its kernel needs.
 */

import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import type { ConsentSnapshot } from '../types';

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
	/** Code-held services and their resolved purpose (unattested `necessary` is `functionality`). */
	readonly codeServices?: Readonly<Record<string, AllConsentNames>>;
	readonly warn?: (message: string) => void;
}

/** How a contract-1 snapshot answers `has`, at a gate clock. */
export type ContractOneHas = (
	snapshot: ConsentSnapshot,
	target: HasTarget | LegacyCondition,
	now?: number
) => boolean;

/** How contract-2 gates answer `has`. */
export type ContractTwoHas = (
	source: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition
) => boolean;

let contractOneHas: ContractOneHas | null = null;
let contractTwoHas: ContractTwoHas | null = null;

/**
 * Sets the contract-1 answer. The contract-1 kernel calls it on creation,
 * so every contract-1 snapshot is read with the evaluator that made it.
 *
 * @internal
 */
export const registerContractOneHas = function registerContractOneHas(
	answer: ContractOneHas
): void {
	contractOneHas = answer;
};

/**
 * Sets the contract-2 answer. The contract-2 kernel and session call it on
 * creation.
 *
 * @internal
 */
export const registerContractTwoHas = function registerContractTwoHas(
	answer: ContractTwoHas
): void {
	contractTwoHas = answer;
};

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
	// Only the kernel that made a snapshot registers its answer; without one, nothing is open.
	return (
		(input.contract === 2
			? contractTwoHas?.(input, target)
			: contractOneHas?.(input, target, now)) ?? false
	);
};
