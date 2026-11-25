import type { AllConsentNames } from '../../consent/consent-types';
import type { HasCondition } from '../../libs/has';
import type { ScriptDeclaration } from '../../libs/script-loader/types';

/**
 * What a script gates on under contract 1: its `category`, else its
 * `purpose`. `undefined` for a script only a `service` gates, which no
 * contract-1 category can allow, so it never loads there.
 */
export const legacyCategoryOf = function legacyCategoryOf(
	script: ScriptDeclaration
): HasCondition<AllConsentNames> | undefined {
	return script.category ?? script.purpose;
};
