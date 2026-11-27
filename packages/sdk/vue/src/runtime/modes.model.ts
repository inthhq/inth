/**
 * The policies session modes a plain Vue app's `app.use(inth, …)` selects:
 * `manifest()`, `hosted()`, `testing()`, or an explicit `policyPacks()`
 * contract.
 *
 * `projectUrl` and the schema-3 build `snapshot` default to
 * `@inth/sdk/generated`, which `consentManifest()` from `@inth/vue/vite`
 * fills in during the build.
 */
import {
	projectUrl as builtProjectUrl,
	snapshot as builtSnapshot,
} from '@inth/sdk/generated';
import type { HostedMode } from '@inth/sdk/modes';
import type { RuntimeContract } from '@inth/sdk/runtime';
import type { V3InitOutput, V3Manifest } from '@inth/sdk/schema/v3';
import {
	createManifestTransport,
	createV2Transport,
	policyPacks,
} from '@inth/sdk/session';
import type {
	FetchLike,
	PolicyPacksOptions,
	V2Transport,
} from '@inth/sdk/session';
import { territoryOf } from '@inth/sdk/testing';

import type { ConsentTesting, TestingContractContext } from '../testing';
import { VITE_PROJECT_URL_ENV } from './env-names.model';
import { withInitialInit } from './session-first-paint.model';

/** Options for {@link manifest}. */
export interface ManifestModeOptions {
	/** Project URL serving `/v1/consent/manifest` and `/v1/consent/wording`. */
	projectUrl?: string;
	/** Known visitor territory (`country` / `region`) for table lookups. */
	inputs?: {
		country?: string;
		region?: string;
	};
	/** Explicit territory code such as `'DE'` or `'US-CA'`. */
	territory?: string | null;
	/** Custom fetch implementation. */
	fetch?: typeof globalThis.fetch;
	/** Extra headers sent with manifest and init requests. */
	headers?: Record<string, string>;
	/** Pre-loaded schema-3 manifest snapshot. */
	snapshot?: V3Manifest;
	/** `'runtime'` skips the build snapshot and fetches at runtime. */
	source?: 'build' | 'runtime';
}

/** Serializable manifest mode descriptor consumed by `app.use(inth, { mode: manifest() })`. */
export interface VueManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

/** Values accepted by the `inth` plugin's `mode` option. */
export type VueConsentMode = VueManifestMode | HostedMode | ConsentTesting;

/**
 * Bundlers replace `process.env.NODE_ENV` at build time, so production
 * bundles drop the setup hint behind it.
 */
declare const process: { env: { NODE_ENV?: string } };

/** The error for a mode with no backend URL, with the setup hint in dev. */
const missingProjectUrl = function missingProjectUrl(
	mode: 'hosted' | 'manifest',
	pkg = 'inth'
): Error {
	let hint = '';
	try {
		if (process.env.NODE_ENV !== 'production') {
			hint = ` Add consentManifest() from @inth/vue/vite to vite.config.ts and set ${VITE_PROJECT_URL_ENV}, or pass \`projectUrl\`.`;
		}
	} catch {
		// No bundler and no `process`: the short message has to do.
	}
	return new Error(
		mode === 'hosted'
			? `${pkg}: \`projectUrl\` is required.${hint}`
			: `${pkg}: ${mode}() has no backend URL.${hint}`
	);
};

const trimTrailingSlash = (url: string): string => url.replace(/\/+$/u, '');

/**
 * Resolve the visitor's policy from `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session, falling back to
 * `/v1/consent/init` when a territory or wording cannot be answered from the
 * manifest table.
 *
 * Without options it uses the backend URL (and schema-3 manifest snapshot,
 * when bundled) that `consentManifest()` from `@inth/vue/vite` read during
 * the build.
 *
 * @param options - Overrides for backend URL, territory, fetch and headers.
 * @returns A manifest mode descriptor for `mode`.
 * @throws {Error} When no backend URL is set or derivable.
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): VueManifestMode {
	const resolvedProjectUrl = options.projectUrl ?? builtProjectUrl;
	if (resolvedProjectUrl === undefined) {
		throw missingProjectUrl('manifest');
	}
	const snapshot =
		options.source === 'runtime'
			? undefined
			: (options.snapshot ??
				(builtSnapshot &&
				typeof builtSnapshot === 'object' &&
				'schema' in builtSnapshot &&
				(builtSnapshot as { schema?: unknown }).schema === 3
					? (builtSnapshot as unknown as V3Manifest)
					: undefined));
	const result: VueManifestMode = {
		...options,
		projectUrl: resolvedProjectUrl,
		type: 'manifest',
	};
	if (snapshot) {
		result.snapshot = snapshot;
	}
	return result;
};

/** Whether `value` is a valid policies session `RuntimeContract` (`policyPacks()`). */
export const isRuntimeContract = (value: unknown): value is RuntimeContract =>
	typeof value === 'object' &&
	value !== null &&
	(value as { contract?: unknown }).contract === 2 &&
	typeof (value as { createKernel?: unknown }).createKernel === 'function';

const territoryFromManifest = (
	mode: ManifestModeOptions,
	overrides?: { country?: string; region?: string }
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

/** Options for {@link resolveSessionContract}. @internal */
export interface ResolveSessionContractOptions {
	contract?: unknown;
	mode?: VueConsentMode;
	projectUrl?: string;
	enabled?: boolean;
	consentSource?: unknown;
	overrides?: { country?: string; region?: string };
	headers?: Record<string, string>;
	fetch?: typeof globalThis.fetch;
	onIdentityTokenExpired?: PolicyPacksOptions['onIdentityTokenExpired'];
	testingContext?: TestingContractContext;
	initialInit?: V3InitOutput;
	pkg?: string;
	/** Set `false` to skip reading `@inth/sdk/generated` (used by Nuxt). */
	useGeneratedProjectUrl?: boolean;
}

const wrapInitialInit = (
	transport: V2Transport,
	initialInit: V3InitOutput | undefined
): V2Transport =>
	initialInit ? withInitialInit(transport, initialInit) : transport;

const generatedFallbackUrl = (
	useGeneratedProjectUrl: boolean | undefined
): string | undefined =>
	useGeneratedProjectUrl === false ? undefined : builtProjectUrl;

const makePolicyPacks = (
	base: PolicyPacksOptions,
	onIdentityTokenExpired: PolicyPacksOptions['onIdentityTokenExpired']
): RuntimeContract => {
	if (onIdentityTokenExpired) {
		return policyPacks({ ...base, onIdentityTokenExpired });
	}
	return policyPacks(base);
};

const resolveManifestContract = (
	manifestOptions: VueManifestMode,
	resolvedProjectUrl: string | undefined,
	options: ResolveSessionContractOptions,
	pkg: string
): { contract: RuntimeContract; projectUrl: string } => {
	if (!resolvedProjectUrl) {
		throw missingProjectUrl('manifest', pkg);
	}
	const territory = territoryFromManifest(manifestOptions, options.overrides);
	const cache = manifestOptions.snapshot
		? new Map<string, V3Manifest>([
				[trimTrailingSlash(resolvedProjectUrl), manifestOptions.snapshot],
			])
		: undefined;
	const mergedHeaders =
		options.headers || manifestOptions.headers
			? { ...options.headers, ...manifestOptions.headers }
			: undefined;
	const manifestTransportOptions: Parameters<
		typeof createManifestTransport
	>[0] = {
		backendURL: resolvedProjectUrl,
		cache,
		fetch: (manifestOptions.fetch ?? options.fetch) as FetchLike | undefined,
		headers: mergedHeaders,
	};
	if (territory !== undefined) {
		manifestTransportOptions.territory = territory;
	}
	const transport = wrapInitialInit(
		createManifestTransport(manifestTransportOptions),
		options.initialInit
	);
	return {
		contract: makePolicyPacks({ transport }, options.onIdentityTokenExpired),
		projectUrl: resolvedProjectUrl,
	};
};

const resolveHostedContract = (
	hostedOptions:
		| (HostedMode & {
				projectUrl?: string;
				headers?: Record<string, string>;
				fetch?: typeof globalThis.fetch;
		  })
		| undefined,
	resolvedProjectUrl: string | undefined,
	options: ResolveSessionContractOptions,
	pkg: string
): { contract: RuntimeContract; projectUrl: string } => {
	if (!resolvedProjectUrl) {
		throw missingProjectUrl('hosted', pkg);
	}
	const mergedHeaders =
		options.headers || hostedOptions?.headers
			? { ...options.headers, ...hostedOptions?.headers }
			: undefined;
	const customFetch = hostedOptions?.fetch ?? options.fetch;
	if (
		(mergedHeaders && Object.keys(mergedHeaders).length > 0) ||
		customFetch ||
		options.initialInit
	) {
		const transport = wrapInitialInit(
			createV2Transport({
				backendURL: resolvedProjectUrl,
				fetch: customFetch as FetchLike | undefined,
				headers: mergedHeaders,
			}),
			options.initialInit
		);
		return {
			contract: makePolicyPacks({ transport }, options.onIdentityTokenExpired),
			projectUrl: resolvedProjectUrl,
		};
	}
	return {
		contract: makePolicyPacks(
			{ backendURL: resolvedProjectUrl },
			options.onIdentityTokenExpired
		),
		projectUrl: resolvedProjectUrl,
	};
};

/**
 * Turns Vue/Nuxt plugin options into the policies session `RuntimeContract`
 * and resolved `projectUrl`.
 *
 * @throws {Error} When `contract` is invalid or `projectUrl` is missing when required.
 * @internal
 */
export const resolveSessionContract = function resolveSessionContract(
	options: ResolveSessionContractOptions
): { contract: RuntimeContract; projectUrl: string | undefined } {
	const pkg = options.pkg ?? '@inth/vue';
	const { contract, mode, onIdentityTokenExpired } = options;

	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			const fallbackUrl =
				options.projectUrl ??
				generatedFallbackUrl(options.useGeneratedProjectUrl);
			return { contract, projectUrl: fallbackUrl };
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass \`policyPacks()\` from "@inth/vue".`
		);
	}

	if (mode && mode.type === 'testing') {
		if (typeof mode.sessionContract !== 'function') {
			throw new Error(
				`${pkg}: testing() mode is missing its session contract builder. Import testing() from "@inth/vue/testing".`
			);
		}
		return {
			contract: mode.sessionContract({
				...options.testingContext,
				onIdentityTokenExpired,
			}),
			projectUrl: undefined,
		};
	}

	const hostedOptions =
		mode && mode.type === 'hosted'
			? (mode as HostedMode & {
					projectUrl?: string;
					headers?: Record<string, string>;
					fetch?: typeof globalThis.fetch;
				})
			: undefined;
	const manifestOptions = mode && mode.type === 'manifest' ? mode : undefined;
	const resolvedProjectUrl =
		options.projectUrl ??
		manifestOptions?.projectUrl ??
		hostedOptions?.projectUrl ??
		generatedFallbackUrl(options.useGeneratedProjectUrl);

	if (options.enabled === false || options.consentSource) {
		return {
			contract: makePolicyPacks({}, onIdentityTokenExpired),
			projectUrl: resolvedProjectUrl,
		};
	}

	if (manifestOptions) {
		return resolveManifestContract(
			manifestOptions,
			resolvedProjectUrl,
			options,
			pkg
		);
	}

	return resolveHostedContract(hostedOptions, resolvedProjectUrl, options, pkg);
};
