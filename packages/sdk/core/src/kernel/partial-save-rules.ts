/**
 * The rules of a save the person did not make in full: an agent's, which
 * records refusals only, or the person's approval of some grants an agent
 * prepared (`renew: false`). The consent tools supply them when they load,
 * so a page without the tools carries none of them.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentSnapshot } from '../consent-kernel.model';
import type {
	EvaluationPolicy,
	ExplicitChoice,
	OptionalConsentCategory,
} from '../consent-record/types';
import { sharedRegistry } from '../libs/shared-registry';

/** What a partial save is. */
export interface PartialSave {
	/** `'none'`: an agent's save, refusals only. `'new'`: some grants approved. */
	readonly grants: 'none' | 'new';
	readonly previous: ExplicitChoice | null;
	readonly policy: EvaluationPolicy;
	readonly actionAt: number;
}

/** @internal */
export interface PartialSaveRules {
	/** Whether a grant of `key` keeps the person's decision, not recorded. */
	keepsGrant: (save: PartialSave, key: OptionalConsentCategory) => boolean;
	/**
	 * The vendor grants a partial save sends: only the vendors it moved.
	 * `undefined` when it moved none.
	 */
	vendorGrants: (
		grants: Readonly<Record<string, boolean>>,
		previous: ConsentSnapshot['vendorChoice']
	) => Record<string, boolean> | undefined;
}

/**
 * Shared by every copy of this module, such as the one the consent tools'
 * self-contained chunk carries.
 *
 * @internal
 */
export const partialSaveRules = sharedRegistry('partial-save-rules', () => ({
	current: undefined as PartialSaveRules | undefined,
}));
