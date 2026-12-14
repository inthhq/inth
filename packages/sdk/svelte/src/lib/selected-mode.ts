/**
 * Resolves the policies session contract and project URL for an
 * `<InthProvider>` or `createConsentRuntime()` call.
 *
 * Always produces a policies session `RuntimeContract` (`policies(...)`):
 * - explicit `contract: policies(...)` wins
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
import {
	assertRemovedOptionsAbsent as assertRemovedOptionsAbsentCore,
	createV2Transport,
	isRuntimeContract,
	lazyTransport,
	policies,
	resolveManifestTerritory,
	territoryRequestHeaders,
} from '@inth/sdk/session';
import type { FetchLike, PoliciesOptions } from '@inth/sdk/session';

import type { SvelteConsentMode } from './manager-options.model';
import type { SvelteManifestMode, SvelteTestingMode } from './mode-types';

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
	assertRemovedOptionsAbsentCore(options, pkg);
};

/** Options accepted by {@link resolveSessionMode}. @internal */
export interface ResolveSessionModeInput {
	contract?: RuntimeContract;
	enabled?: boolean;
	mode?: SvelteConsentMode;
	onIdentityTokenExpired?: PoliciesOptions['onIdentityTokenExpired'];
	overrides?: KernelOverrides;
	pkg?: string;
	projectUrl?: string;
	routePrefix?: string;
}

/** Resolved contract and projectUrl for `createSessionRuntimeWith`. @internal */
export interface ResolvedSessionMode {
	contract: RuntimeContract;
	projectUrl: string | undefined;
}

const buildManifestContract = function buildManifestContract(
	manifestMode: SvelteManifestMode,
	projectUrl: string | undefined,
	routePrefix: string | undefined,
	overrides: KernelOverrides | undefined,
	onIdentityTokenExpired: PoliciesOptions['onIdentityTokenExpired'],
	pkg: string
): RuntimeContract {
	const backendURL = projectUrl ?? routePrefix;
	if (!backendURL) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required for manifest() mode. Set \`projectUrl\` on <InthProvider> or configure VITE_INTH_PROJECT_URL.`
		);
	}
	const modeTerritory = resolveManifestTerritory(manifestMode);
	const effectiveTerritory = resolveManifestTerritory(manifestMode, overrides);
	const transport = routePrefix
		? createV2Transport({
				backendURL,
				fetch: manifestMode.fetch as FetchLike | undefined,
				headers: manifestMode.headers,
				initBaseURL: routePrefix,
				initHeaders:
					effectiveTerritory === null
						? undefined
						: territoryRequestHeaders(effectiveTerritory),
				sdkMode: 'manifest',
				sdkPackage: '@inth/svelte',
			})
		: lazyTransport(async () => {
				const { createManifestTransport } =
					await import('@inth/sdk/session-manifest');
				const transportOptions: Parameters<typeof createManifestTransport>[0] =
					{
						backendURL,
						fetch: manifestMode.fetch as FetchLike | undefined,
						headers: manifestMode.headers,
						sdkPackage: '@inth/svelte',
					};
				if (manifestMode.snapshot && manifestMode.source !== 'runtime') {
					transportOptions.snapshot = manifestMode.snapshot;
				}
				if (routePrefix !== undefined) {
					transportOptions.manifestBaseURL = routePrefix;
				}
				if (modeTerritory !== undefined) {
					transportOptions.territory = modeTerritory;
				}
				return createManifestTransport(transportOptions);
			});
	const sessionOptions: PoliciesOptions = { transport };
	if (onIdentityTokenExpired) {
		sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
	}
	return policies(sessionOptions);
};

const buildRoutePrefixContract = (
	projectUrl: string | undefined,
	routePrefix: string,
	overrides: KernelOverrides | undefined,
	onIdentityTokenExpired: PoliciesOptions['onIdentityTokenExpired']
): RuntimeContract => {
	const transport = createV2Transport({
		backendURL: projectUrl ?? routePrefix,
		initBaseURL: routePrefix,
		initHeaders: territoryRequestHeaders(
			resolveManifestTerritory({}, overrides)
		),
		sdkPackage: '@inth/svelte',
	});
	const sessionOptions: PoliciesOptions = { transport };
	if (onIdentityTokenExpired) {
		sessionOptions.onIdentityTokenExpired = onIdentityTokenExpired;
	}
	return policies(sessionOptions);
};

const modeProjectUrlOf = (
	mode: SvelteConsentMode | undefined
): string | undefined =>
	mode && typeof mode === 'object' && 'projectUrl' in mode
		? (mode as { projectUrl?: string }).projectUrl
		: undefined;

/**
 * Resolves the policies session `RuntimeContract` and `projectUrl` from
 * provider/runtime options.
 *
 * @internal
 */
/** Bundlers replace `process.env.NODE_ENV` at build time so production bundles drop `./testing`. */
declare const process: { env: { NODE_ENV?: string } };

const buildTestingContract = function buildTestingContract(
	testingMode: SvelteTestingMode,
	pkg: string
): RuntimeContract {
	// A descriptor serialized from `loadConsent` has no factory. Load the
	// testing transport on first use so production bundles never include it.
	if (testingMode.sessionContract) {
		return testingMode.sessionContract();
	}
	if (process.env.NODE_ENV !== 'production') {
		return policies({
			transport: lazyTransport(async () => {
				const { transportForTesting } = await import('./testing');
				return transportForTesting(testingMode);
			}),
		});
	}
	throw new Error(
		`${pkg}/testing: testing() cannot be used in production builds.`
	);
};

export const resolveSessionMode = function resolveSessionMode(
	options: ResolveSessionModeInput
): ResolvedSessionMode {
	const pkg = options.pkg ?? '@inth/svelte';
	assertRemovedOptionsAbsent(options as Record<string, unknown>, pkg);

	const { contract, mode, onIdentityTokenExpired, overrides, routePrefix } =
		options;
	const projectUrl =
		options.projectUrl ?? modeProjectUrlOf(mode) ?? builtProjectUrl;

	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			return { contract, projectUrl };
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass policies() from "@inth/svelte" or omit \`contract\` to use the default policies session.`
		);
	}

	if (mode && typeof mode === 'object' && mode.type === 'testing') {
		return {
			contract: buildTestingContract(mode as SvelteTestingMode, pkg),
			projectUrl,
		};
	}

	if (mode && typeof mode === 'object' && mode.type === 'manifest') {
		return {
			contract: buildManifestContract(
				mode as SvelteManifestMode,
				projectUrl,
				routePrefix,
				overrides,
				onIdentityTokenExpired,
				pkg
			),
			projectUrl,
		};
	}

	if (mode === undefined && routePrefix) {
		return {
			contract: buildRoutePrefixContract(
				projectUrl,
				routePrefix,
				overrides,
				onIdentityTokenExpired
			),
			projectUrl,
		};
	}

	const sessionOptions: PoliciesOptions | undefined = onIdentityTokenExpired
		? { onIdentityTokenExpired }
		: undefined;
	const resolvedContract = policies(sessionOptions);
	if (
		options.enabled !== false &&
		!projectUrl &&
		!resolvedContract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use policies({ transport | policy | backendURL }) or testing() from "@inth/svelte/testing" in tests.`
		);
	}
	return { contract: resolvedContract, projectUrl };
};
