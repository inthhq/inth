/**
 * `policies()`: the runtime option that runs the contract-2 kernel.
 */
import { createSessionKernel } from '../kernel/session-kernel';
import type { RuntimeContract } from '../runtime/consent-runtime.model';
import type { ConsentSessionOptions } from './session';

/**
 * Session options a runtime passes through to the policies session;
 * `backendURL` defaults to the runtime's `projectUrl`. Includes
 * `onIdentityTokenExpired` for refreshing an expired signed-in `identityToken`.
 */
export type PoliciesOptions = Omit<ConsentSessionOptions, 'contract'>;

/** Session options that supply their own backend, transport, or inline policy. */
export type OwnBackendPoliciesOptions = PoliciesOptions &
	(
		| { backendURL: string }
		| { transport: NonNullable<PoliciesOptions['transport']> }
		| { policy: NonNullable<PoliciesOptions['policy']> }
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
 *   contract: policies({
 *     onIdentityTokenExpired: () => fetchFreshIdentityToken(),
 *   }),
 *   projectUrl: 'https://your-project.inth.app',
 *   user: { externalId: 'usr_1', identityToken },
 * });
 * ```
 */
export function policies(
	options: OwnBackendPoliciesOptions
): RuntimeContract & { readonly hasOwnBackend: true };
export function policies(options?: PoliciesOptions): RuntimeContract;
export function policies(options: PoliciesOptions = {}): RuntimeContract {
	return {
		backendURL:
			typeof options.backendURL === 'string' &&
			options.backendURL.trim().length > 0
				? options.backendURL
				: undefined,
		contract: 2,
		createKernel: (
			config,
			{ experiment, persistence, pkg, projectUrl, storageConfig }
		) => {
			const session: PoliciesOptions = {
				backendURL: projectUrl,
				sdkPackage: pkg,
			};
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
