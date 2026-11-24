/**
 * The contract-2 snapshot fields as a contract-1 kernel fills them: no
 * policy, no session, no gates. `firstLayer` and `signals` follow the
 * rule evaluator's prompt requirement and GPC signal.
 */
import type { PromptRequirement } from '../consent-record/types';
import type { ConsentSnapshot } from '../types';

type ContractFields = Pick<
	ConsentSnapshot,
	| 'codeServices'
	| 'contract'
	| 'firstLayer'
	| 'gates'
	| 'policy'
	| 'registration'
	| 'session'
	| 'signals'
	| 'wording'
>;

const NO_GATES: ConsentSnapshot['gates'] = Object.freeze(new Map());
const GPC_ON = Object.freeze({ gpc: true });
const GPC_OFF = Object.freeze({ gpc: false });

export const contractOneFields = function contractOneFields(
	promptRequirement: PromptRequirement,
	gpc: boolean
): ContractFields {
	return {
		codeServices: null,
		contract: 1,
		firstLayer: promptRequirement.kind,
		gates: NO_GATES,
		policy: null,
		registration: null,
		session: null,
		signals: gpc ? GPC_ON : GPC_OFF,
		wording: null,
	};
};
