/**
 * `policyPacks()`: the runtime option that runs the contract-2 kernel.
 */
import { createSessionKernel } from '../kernel/session-kernel';
import type { RuntimeContract } from '../runtime/consent-runtime.model';
import type { ConsentSessionOptions } from './session';

/** Session options a runtime passes through; `backendURL` defaults to its `projectUrl`. */
export type PolicyPacksOptions = Omit<ConsentSessionOptions, 'contract'>;

/** Session options that supply their own backend, transport, or inline policy. */
export type OwnBackendPolicyPacksOptions = PolicyPacksOptions &
	(
		| { backendURL: string }
		| { transport: NonNullable<PolicyPacksOptions['transport']> }
		| { policy: NonNullable<PolicyPacksOptions['policy']> }
	);

/**
 * Run the policy-packs session: `/v1/consent/init` is asked for wire schema 3,
 * and a non-schema-3 answer fails start with closed gates instead of falling
 * back to contract 1.
 *
 * @example
 * ```ts
 * init({ contract: policyPacks(), projectUrl: 'https://your-project.inth.app' });
 * ```
 */
export function policyPacks(
	options: OwnBackendPolicyPacksOptions
): RuntimeContract & { readonly hasOwnBackend: true };
export function policyPacks(options?: PolicyPacksOptions): RuntimeContract;
export function policyPacks(
	options: PolicyPacksOptions = {}
): RuntimeContract {
	return {
		contract: 2,
		createKernel: (config, { experiment, projectUrl, storageConfig }) => {
			const session: PolicyPacksOptions = { backendURL: projectUrl };
			if (experiment !== undefined) {
				session.experiment = experiment;
			}
			if (storageConfig !== undefined) {
				session.storageConfig = storageConfig;
			}
			return createSessionKernel({
				...config,
				session: { ...session, ...options },
			});
		},
		hasOwnBackend: Boolean(
			options.backendURL || options.transport || options.policy
		),
	};
}
