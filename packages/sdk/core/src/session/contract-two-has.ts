/**
 * Registers how contract-2 gates are read (`./contract-two-gates`). Only
 * the contract-2 kernel and session import it, so only a page that runs
 * contract 2 carries the gate readers.
 */

import {
	inheritCatalogueLoaderRule,
	loaderRuleOf,
} from '../modules/catalogue-rule';
import { declarationGate } from '../modules/gate-key';
import {
	frameOpen,
	guardKernelFrames,
	reconcileFrame,
} from '../modules/iframe-blocker/contract-two';
import { isTagAllowedUnderPolicy } from '../modules/tag-gate';
import { registerContractTwoGates } from './contract-two-gates';
import type { ContractTwoHas } from './contract-two-gates';
import { gateHas, snapshotSource } from './gate-has';

/**
 * Sets the contract-2 answer to `has`, and with it the gate a script,
 * network rule, tag or iframe waits for. The contract-2 kernel and
 * session call it on creation.
 *
 * @internal
 */
export const registerContractTwoHas = function registerContractTwoHas(
	answer: ContractTwoHas
): void {
	registerContractTwoGates({
		declaration: (declaration, snapshot) =>
			declarationGate(declaration, snapshot, (condition, leafKey) =>
				gateHas({ ...snapshotSource(snapshot), leafKey }, condition)
			),
		frameOpen,
		guardFrames: guardKernelFrames,
		has: answer,
		inheritLoaderRule: inheritCatalogueLoaderRule,
		loaderRule: loaderRuleOf,
		reconcileFrame,
		scriptTag: isTagAllowedUnderPolicy,
	});
};
