/**
 * Where the contract-2 kernel and session register how gates answer
 * `has`, so `hasIn` reaches the gate reader without importing it, and a
 * contract-1 page carries none of it.
 */

import type { ConsentSnapshot } from '../types';
import type { GateSource, HasTarget, LegacyCondition } from './has';

/** How contract-2 gates answer `has`. */
export type ContractTwoHas = (
	source: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition
) => boolean;

let registered: ContractTwoHas | null = null;

/**
 * Sets the contract-2 answer. The contract-2 kernel and session call it on
 * creation.
 *
 * @internal
 */
export const registerContractTwoHas = function registerContractTwoHas(
	answer: ContractTwoHas
): void {
	registered = answer;
};

/** The registered contract-2 answer; without one, nothing is open. @internal */
export const contractTwoHas: ContractTwoHas = (source, target) =>
	registered?.(source, target) ?? false;
