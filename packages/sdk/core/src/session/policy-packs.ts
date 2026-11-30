/**
 * `policyPacks()`: the runtime option that runs the contract-2 kernel.
 */
import { createSessionKernel } from '../kernel/session-kernel';
import type { RuntimeContract } from '../runtime/consent-runtime.model';
import type { ConsentSessionOptions } from './session';

/**
 * Session options a runtime passes through to the policies session;
 * `backendURL` defaults to the runtime's `projectUrl`. Includes
 * `onIdentityTokenExpired` for refreshing an expired signed-in `identityToken`.
 */
export type PolicyPacksOptions = Omit<ConsentSessionOptions, 'contract'>;

/** Session options that supply their own backend, transport, or inline policy. */
export type OwnBackendPolicyPacksOptions = PolicyPacksOptions &
	(
		| { backendURL: string }
		| { transport: NonNullable<PolicyPacksOptions['transport']> }
		| { policy: NonNullable<PolicyPacksOptions['policy']> }
	);

/**
 * Run the policies session: `/v1/consent/init` is asked for wire schema 3,
 * and a non-schema-3 answer fails start with closed gates instead of falling
 * back to contract 1.
 *
 * Pass session options such as `onIdentityTokenExpired` here to refresh an
 * expired `identityToken` on signed-in requests.
 *
 * @example
 * ```ts
 * init({
 *   contract: policyPacks({
 *     onIdentityTokenExpired: () => fetchFreshIdentityToken(),
 *   }),
 *   projectUrl: 'https://your-project.inth.app',
 *   user: { externalId: 'usr_1', identityToken },
 * });
 * ```
 */
export function policyPacks(
	options: OwnBackendPolicyPacksOptions
): RuntimeContract & { readonly hasOwnBackend: true };
export function policyPacks(options?: PolicyPacksOptions): RuntimeContract;
export function policyPacks(options: PolicyPacksOptions = {}): RuntimeContract {
	return {
		backendURL:
			typeof options.backendURL === 'string' &&
			options.backendURL.trim().length > 0
				? options.backendURL
				: undefined,
		contract: 2,
		createKernel: (
			config,
			{ experiment, persistence, projectUrl, storageConfig }
		) => {
			const session: PolicyPacksOptions = { backendURL: projectUrl };
			if (experiment !== undefined) {
				session.experiment = experiment;
			}
			if (persistence === false) {
				session.cookie = null;
				session.indexedDB = null;
				session.locks = null;
				session.storage = null;
				session.storageEvents = null;
			} else if (
				typeof persistence === 'object' &&
				persistence.sync === false
			) {
				session.storageEvents = null;
			}
			if (storageConfig !== undefined) {
				session.storageConfig = storageConfig;
			}
			return createSessionKernel({
				...config,
				session: { ...session, ...options },
			});
		},
		hasOfflinePolicy: Boolean(
			options.policy !== undefined && !options.backendURL && !options.transport
		),
		hasOwnBackend: Boolean(
			options.backendURL || options.transport || options.policy
		),
	};
}
