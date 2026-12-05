/**
 * The Nuxt plugin's consent engine: builds the policies session runtime once
 * loaded. Loaded eagerly on SSR or when a visitor cannot defer, and lazily
 * when `deferred/create-deferred-context.ts` asks for it.
 *
 * @packageDocumentation
 * @internal
 */
import type { IABUnavailableError } from '@inth/sdk/engine';
import { isIABConfigured } from '@inth/sdk/runtime';
import { territoryOf } from '@inth/sdk/session';
import { createVueConsentKernelContext } from '@inth/vue/runtime/create-vue-consent-kernel-context.js';
import type { VueConsentMode } from '@inth/vue/runtime/modes.model.js';
import type { NuxtFirstPaint } from '@inth/vue/runtime/session-first-paint.model.js';
import type {
	RuntimeConsentConfig,
	VueConsentKernelContext,
} from '@inth/vue/runtime/vue-consent-kernel-context.model.js';

import type { NuxtMode } from '../nuxt-mode';
import { withClientData } from '../with-client-data';

/** What the plugin read before it loaded the engine. @internal */
export interface NuxtEngineInput {
	config: RuntimeConsentConfig;
	/** Consent headers the server read from the request. */
	headers: Record<string, string>;
	/** The mode from `nuxt.config.ts`. */
	mode: NuxtMode;
	routePrefix: string | undefined;
	/** Server-resolved first paint from the Nuxt payload. */
	firstPaint: NuxtFirstPaint | undefined;
	onIABUnavailable: (error: IABUnavailableError) => void;
}

/**
 * Turns a serialized Nuxt mode into a Vue session mode or contract.
 * `testing()` dynamically imports `@inth/vue/testing` so production bundles
 * never include `createSessionTestingTransport`.
 */
const resolveNuxtClientMode = async function resolveNuxtClientMode(
	input: NuxtEngineInput
): Promise<{
	config: RuntimeConsentConfig;
	mode: VueConsentMode | undefined;
	projectUrl: string | undefined;
}> {
	const rawMode = withClientData(input.mode, input.headers);
	if (rawMode.type === 'testing') {
		const { createTestingSessionContract } = await import('@inth/vue/testing');
		const contract = createTestingSessionContract(
			{
				iab: rawMode.iab,
				purposes: rawMode.purposes,
				territory: rawMode.territory,
			},
			{
				getTerritory: () =>
					territoryOf(
						input.config.overrides?.country,
						input.config.overrides?.region
					),
				iab: isIABConfigured(input.config.iab),
				onIdentityTokenExpired: input.config.onIdentityTokenExpired,
			}
		);
		return {
			config: { ...input.config, contract },
			mode: undefined,
			projectUrl: undefined,
		};
	}

	const configuredProjectUrl =
		(input.config as { projectUrl?: string }).projectUrl ??
		(rawMode.type === 'hosted'
			? (rawMode as { projectUrl?: string }).projectUrl
			: undefined);

	if (rawMode.type === 'manifest') {
		const backendURL = input.routePrefix ?? configuredProjectUrl;
		return {
			config: input.config,
			mode: {
				headers: rawMode.headers,
				inputs: rawMode.inputs,
				projectUrl: backendURL,
				snapshot: rawMode.snapshot,
				source: rawMode.source,
				territory: rawMode.territory,
				type: 'manifest',
			},
			projectUrl: backendURL,
		};
	}

	return {
		config: input.config,
		mode: rawMode,
		projectUrl: configuredProjectUrl,
	};
};

/**
 * Builds the app's policies session runtime for Nuxt, starting from the
 * server's first paint when present.
 *
 * @throws {IABUnavailableError} When the policy enables `iab-tcf` and `iab` is not set.
 * @internal
 */
export const createNuxtEngineContext = async function createNuxtEngineContext(
	input: NuxtEngineInput
): Promise<VueConsentKernelContext> {
	const resolved = await resolveNuxtClientMode(input);
	return createVueConsentKernelContext({
		config: resolved.config,
		firstPaint: input.firstPaint,
		headers: input.headers,
		host: 'nuxt',
		mode: resolved.mode,
		onIABUnavailable: input.onIABUnavailable,
		projectUrl: resolved.projectUrl,
		useGeneratedProjectUrl: false,
	});
};
