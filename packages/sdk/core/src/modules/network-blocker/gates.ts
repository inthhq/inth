import type { ConsentSnapshot } from '../../consent-kernel.model';
import type { DeclarationGate } from '../gate-key';
/**
 * Where the contract-2 kernel and session register how a network rule
 * reads its gate (`../../session/contract-two-has`), so a contract-1 page
 * carries none of it. Kept apart from the other gate readers
 * (`../../libs/page-globals`): the blocker's tools import nothing that a
 * script-tag build places anywhere else.
 */
import type { NetworkBlockerRule } from './network-blocker-config.model';

/** The gate a network rule waits for. */
export type RuleGate = (
	rule: NetworkBlockerRule,
	snapshot: ConsentSnapshot
) => DeclarationGate;

let registered: RuleGate | null = null;

/** @internal */
export const registerRuleGate = function registerRuleGate(
	gate: RuleGate
): void {
	registered = gate;
};

/** The gate a network rule waits for; closed while nothing is registered. */
export const ruleGate: RuleGate = (rule, snapshot) =>
	registered?.(rule, snapshot) ?? { gate: null, open: false, operation: null };
