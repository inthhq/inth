/**
 * The contract-1 chunk: today's kernel and rule evaluator, loaded by the
 * contract-2 kernel only when `/init` answers contract 1 (impl/sdk.md
 * §3.11).
 *
 * @packageDocumentation
 * @internal
 */
import { POLICY_CONTRACT_VERSION } from '@inth/sdk-schema/types';
import type { InitOutput } from '@inth/sdk-schema/types';

import type { InitResponse, KernelTransport } from '../consent-kernel.model';
import { mapInitOutputToInitResponse } from '../transports/init-output';
import { createV1HostedTransport } from '../transports/v1/hosted';

export { createKernel } from './index';

/**
 * The transport the contract-1 kernel takes over with. Its first `init()`
 * answers with the contract-1 body `/init` already returned, so the
 * hand-over sends no second request; later ones go to `transport`, or,
 * when the kernel had none, to the hosted `/v1` routes at `projectUrl`.
 */
export const contractOneTransport = function contractOneTransport(
	answer: { body: unknown } | { response: InitResponse },
	transport: KernelTransport | undefined,
	hosted: { projectUrl: string; fetch?: unknown } | null
): KernelTransport {
	const base: KernelTransport =
		transport ??
		(hosted
			? createV1HostedTransport({
					fetch: hosted.fetch as typeof globalThis.fetch | undefined,
					projectUrl: hosted.projectUrl,
				})
			: {});
	let first: InitResponse | null =
		'response' in answer
			? answer.response
			: mapInitOutputToInitResponse(
					answer.body as InitOutput,
					{},
					{
						producerContract: POLICY_CONTRACT_VERSION,
					}
				);
	const init: KernelTransport['init'] = (ctx) => {
		if (first) {
			const response = first;
			first = null;
			return Promise.resolve(response);
		}
		return base.init
			? base.init(ctx)
			: Promise.reject(new Error('Inth: no transport answers /init'));
	};
	return { ...base, init };
};
