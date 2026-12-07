import type { AllConsentNames } from '../../consent/consent-types';
import type { HasCondition } from '../../libs/has';
import type { ScriptDeclaration } from '../../libs/script-loader/script.model';

/**
 * What a script gates on under contract 1 on a page that can run contract
 * 2: its `category`, else its `purpose`. `undefined` for a script only a
 * `service` gates, which no contract-1 category can allow, so it never
 * loads there. A script build reads `category` alone.
 */
export const legacyCategoryOf = function legacyCategoryOf(
	script: ScriptDeclaration
): HasCondition<AllConsentNames> | undefined {
	return script.category ?? script.purpose;
};
