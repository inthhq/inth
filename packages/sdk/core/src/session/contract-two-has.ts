/**
 * Registers how contract-2 gates are read: `has` (`./contract-two-gates`)
 * and the gate a script, network rule, tag or iframe waits for
 * (`../libs/page-globals`). Only the contract-2 kernel and session import
 * it, so only a page that runs contract 2 carries the gate readers.
 */

import { registerContractTwoGates } from '../libs/page-globals';
import type { DeclarationSnapshot } from '../libs/page-globals';
import { inheritCatalogueLoaderRule } from '../modules/catalogue-rule';
import { declarationGate, iabNeedsFrom } from '../modules/gate-key';
import type { GateDeclaration } from '../modules/gate-key';
import {
	frameOpen,
	reconcileFrame,
	watchFrames,
} from '../modules/iframe-blocker/contract-two';
import { registerFrameGates } from '../modules/iframe-blocker/gates';
import { registerRuleGate } from '../modules/network-blocker/gates';
import { contractTwoScriptGate } from '../modules/script-loader/contract-two';
import { isTagAllowedUnderPolicy } from '../modules/tag-gate';
import { registerHasAnswer } from './contract-two-gates';
import type { ContractTwoHas } from './contract-two-gates';
import { gateHas, snapshotSource } from './gate-has';

const declaration = (gated: GateDeclaration, snapshot: DeclarationSnapshot) =>
	declarationGate(gated, snapshot, (condition, leafKey) =>
		gateHas(
			{ ...snapshotSource(snapshot), leafKey, warn: undefined },
			condition
		)
	);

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
	registerHasAnswer(answer);
	registerContractTwoGates({
		declaration,
		frameOpen,
		inheritLoaderRule: inheritCatalogueLoaderRule,
		script: (script, snapshot) =>
			contractTwoScriptGate(script, snapshot, (condition, leafKey) =>
				gateHas(
					{ ...snapshotSource(snapshot), leafKey, warn: undefined },
					condition
				)
			),
		scriptTag: isTagAllowedUnderPolicy,
	});
	registerFrameGates({ reconcileFrame, watchFrames });
	// The gate fields only: a `load` a page writes on a rule is no catalogue rule.
	registerRuleGate((rule, snapshot) =>
		declaration(
			{
				category: rule.category,
				iab: iabNeedsFrom(rule),
				operation: rule.operation,
				purpose: rule.purpose,
				service: rule.service,
				vendor: rule.vendor,
			},
			snapshot
		)
	);
};
