import type { ContractTwoTap } from './contract-two-tap';

/**
 * Contract 2: the policy is set, its view is for the site's current age,
 * and the envelope still has the tapped control. Accept-all and reject-all
 * exist only on a choice first layer, acknowledge only on a notice one.
 */
export const contractTwoTapApplies: ContractTwoTap = (tap, snapshot) =>
	snapshot.policy !== null &&
	snapshot.session?.held !== true &&
	(tap.action === 'customize' ||
		snapshot.firstLayer === (tap.action === 'dismiss' ? 'notice' : 'choice'));
