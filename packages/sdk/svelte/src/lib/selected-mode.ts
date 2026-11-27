/**
 * Resolves the policies session contract and project URL for an
 * `<InthProvider>` or `createConsentRuntime()` call.
 *
 * Always produces a policies session `RuntimeContract` (`policyPacks(...)`):
 * - explicit `contract: policyPacks(...)` wins
 * - `mode: testing(...)` builds an in-memory session testing transport
 * - `mode: manifest(...)` builds a schema-3 `createManifestTransport`
 * - `mode: hosted(...)` or omitted uses hosted `/v1/consent/init`
 *
 * Passing the removed `prefetch` or `userConsent` options throws with the
 * replacement API name.
 *
 * @packageDocumentation
 * @internal
 */
import type { KernelOverrides } from '@inth/sdk/engine';
import { projectUrl as builtProjectUrl } from '@inth/sdk/generated';
import type { RuntimeContract } from '@inth/sdk/runtime';
import type { V3Manifest } from '@inth/sdk/schema/v3';
import { createManifestTransport, policyPacks } from '@inth/sdk/session';
import type { FetchLike, PolicyPacksOptions } from '@inth/sdk/session';
import { territoryOf } from '@inth/sdk/testing';

import type { SvelteConsentMode } from './manager-options.model';
import type { SvelteManifestMode, SvelteTestingMode } from './mode-types';
import { sessionContractForTesting } from './testing';

const isRuntimeContract = (value: unknown): value is RuntimeContract =>
	typeof value === 'object' &&
	value !== null &&
	(value as { contract?: unknown }).contract === 2 &&
	typeof (value as { createKernel?: unknown }).createKernel === 'function';

const trimTrailingSlash = (url: string): string => url.replace(/\/+$/u, '');

const territoryFromManifest = (
	mode: SvelteManifestMode,
	overrides: KernelOverrides | undefined
): string | null | undefined => {
	if (mode.territory !== undefined) {
		return mode.territory;
	}
	const country = overrides?.country ?? mode.inputs?.country;
	const region = overrides?.region ?? mode.inputs?.region;
	if (!country) {
		return undefined;
	}
	return territoryOf(country, region);
};

/**
 * Throws an actionable error when a caller passes the removed `prefetch` or
 * `userConsent` option.
 *
 * @internal
 */
export const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: Record<string, unknown>,
	pkg = '@inth/svelte'
): void {
	if (options.userConsent !== undefined) {
		throw new Error(
			`${pkg}: \`userConsent\` has been removed. Use \`readVerifiedState()\` + \`resolveFirstPaint()\` (\`firstPaintInput.state\`) from "@inth/sdk/session" on the server, and \`user: { externalId, identityToken }\` on the client.`
		);
	}
	if (options.prefetch !== undefined) {
		throw new Error(
			`${pkg}: \`prefetch\` has been removed. The policies session reads \`/v1/consent/init\` directly, or use \`resolveFirstPaint()\` / \`firstPaintForRequest()\` from "@inth/sdk/session" for server first paint.`
		);
	}
};

/** Options accepted by {@link resolveSessionMode}. @internal */
export interface ResolveSessionModeInput {
	contract?: RuntimeContract;
	enabled?: boolean;
	mode?: SvelteConsentMode;
	onIdentityTokenExpired?: PolicyPacksOptions['onIdentityTokenExpired'];
	overrides?: KernelOverrides;
	pkg?: string;
	projectUrl?: string;
}

/** Resolved contract and projectUrl for `createSessionRuntimeWith`. @internal */
export interface ResolvedSessionMode {
	contract: RuntimeContract;
	projectUrl: string | undefined;
}

const buildManifestContract = function buildManifestContract(
	manifestMode: SvelteManifestMode,
	projectUrl: string | undefined,
	overrides: KernelOverrides | undefined,
	onIdentityTokenExpired: PolicyPacksOptions['onIdentityTokenExpired'],
	pkg: string
): RuntimeContract {
	if (!projectUrl) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required for manifest() mode. Set \`projectUrl\` on <InthProvider> or configure VITE_INTH_PROJECT_URL.`
		);
	}
	const territory = territoryFromManifest(manifestMode, overrides);
	const cache = new Map<string, V3Manifest>();
	if (manifestMode.snapshot && manifestMode.source !== 'runtime') {
		cache.set(trimTrailingSlash(projectUrl), manifestMode.snapshot);
	}
	const transportOptions: Parameters<typeof createManifestTransport>[0] = {
		backendURL: projectUrl,
		cache,
		fetch: manifestMode.fetch as FetchLike | undefined,
		headers: manifestMode.headers,
	};
	if (territory !== undefined) {
		transportOptions.territory = territory;
	}
	const sessionOptions: PolicyPacksOptions = {
		transport: createManifestTransport(transportOptions),
	};
	if (onIdentityTokenExpired) {
		sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
	}
	return policyPacks(sessionOptions);
};

/**
 * Resolves the policies session `RuntimeContract` and `projectUrl` from
 * provider/runtime options.
 *
 * @internal
 */
export const resolveSessionMode = function resolveSessionMode(
	options: ResolveSessionModeInput
): ResolvedSessionMode {
	const pkg = options.pkg ?? '@inth/svelte';
	assertRemovedOptionsAbsent(options as Record<string, unknown>, pkg);

	const { contract, mode, onIdentityTokenExpired, overrides } = options;
	const modeProjectUrl =
		mode && typeof mode === 'object' && 'projectUrl' in mode
			? (mode as { projectUrl?: string }).projectUrl
			: undefined;
	const projectUrl = options.projectUrl ?? modeProjectUrl ?? builtProjectUrl;

	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			return { contract, projectUrl };
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass policyPacks() from "@inth/svelte" or omit \`contract\` to use the default policies session.`
		);
	}

	if (mode && typeof mode === 'object' && mode.type === 'testing') {
		const testingMode = mode as SvelteTestingMode;
		const resolved = testingMode.sessionContract
			? testingMode.sessionContract(overrides)
			: sessionContractForTesting(testingMode, overrides);
		return { contract: resolved, projectUrl };
	}

	if (mode && typeof mode === 'object' && mode.type === 'manifest') {
		return {
			contract: buildManifestContract(
				mode as SvelteManifestMode,
				projectUrl,
				overrides,
				onIdentityTokenExpired,
				pkg
			),
			projectUrl,
		};
	}

	const sessionOptions: PolicyPacksOptions | undefined = onIdentityTokenExpired
		? { onIdentityTokenExpired }
		: undefined;
	const resolvedContract = policyPacks(sessionOptions);
	if (
		options.enabled !== false &&
		!projectUrl &&
		!resolvedContract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use policyPacks({ transport | policy | backendURL }) or testing() from "@inth/svelte/testing" in tests.`
		);
	}
	return { contract: resolvedContract, projectUrl };
};
