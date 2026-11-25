/**
 * `policyPacks()`: the runtime option that runs the contract-2 kernel.
 */
import { createSessionKernel } from '../kernel/session-kernel';
import type { RuntimeContract } from '../runtime/consent-runtime.model';
import type { ConsentSessionOptions } from './session';

/** Session options a runtime passes through; `backendURL` defaults to its `projectUrl`. */
export type PolicyPacksOptions = Omit<ConsentSessionOptions, 'contract'>;

/**
 * Run the policy-packs session: `/init` is asked for contract 2, and the
 * contract-1 kernel loads only when the backend answers contract 1.
 *
 * @example
 * ```ts
 * init({ contract: policyPacks(), projectUrl: 'https://your-project.inth.app' });
 * ```
 */
export const policyPacks = function policyPacks(
	options: PolicyPacksOptions = {}
): RuntimeContract {
	return {
		contract: 2,
		createKernel: (config, { projectUrl }) =>
			createSessionKernel({
				...config,
				session: { backendURL: projectUrl, ...options },
			}),
	};
};
