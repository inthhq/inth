/**
 * Where the contract-2 kernel and session register how gates answer `has`
 * (`./contract-two-has`), so `hasIn` reaches the gate reader without
 * importing it, and a contract-1 page carries none of it. The other gate
 * readers are registered in `../libs/page-globals`.
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type { GateSource, HasTarget, LegacyCondition } from './has';

/** How contract-2 gates answer `has`. */
export type ContractTwoHas = (
	source: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition
) => boolean;

let registered: ContractTwoHas | null = null;

/** Sets the contract-2 answer. @internal */
export const registerHasAnswer = function registerHasAnswer(
	answer: ContractTwoHas
): void {
	registered = answer;
};

/** The registered session gate answer; without one, nothing is open. @internal */
export const sessionHas: ContractTwoHas = (source, target) =>
	registered?.(source, target) ?? false;

/** @deprecated Use {@link sessionHas}. @internal */
export const contractTwoHas: ContractTwoHas = sessionHas;
