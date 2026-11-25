/**
 * Where the contract-2 kernel registers whether an early tap still
 * applies, so a contract-1 page carries none of it.
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { EarlyConsentTap } from '../libs/page-globals';

/** Whether an early tap applies to a contract-2 snapshot. */
export type ContractTwoTap = (
	tap: EarlyConsentTap,
	snapshot: ConsentSnapshot
) => boolean;

let registered: ContractTwoTap | null = null;

/**
 * Sets the contract-2 answer. The contract-2 kernel calls it on creation.
 *
 * @internal
 */
export const registerContractTwoTap = function registerContractTwoTap(
	applies: ContractTwoTap
): void {
	registered = applies;
};

/** The registered contract-2 answer; without one, no tap applies. @internal */
export const contractTwoTap: ContractTwoTap = (tap, snapshot) =>
	registered?.(tap, snapshot) ?? false;
