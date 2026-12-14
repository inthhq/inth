/**
 * The policies session modes a Solid app's `InthProvider` selects:
 * `manifest()`, `hosted()`, `testing()`, or an explicit `policies()`
 * contract.
 *
 * `projectUrl` and the schema-3 build `snapshot` default to
 * `@inth/sdk/generated`, which `consentManifest()` from `@inth/solid/vite`
 * fills in during the build. An app built without the plugin passes
 * `projectUrl` itself.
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
	isRuntimeContract,
	policies,
	resolveManifestTerritory,
} from '@inth/sdk/session';
import type {
	FetchLike,
	PoliciesOptions,
	V2Transport,
} from '@inth/sdk/session';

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

/** Serializable manifest mode descriptor consumed by `<InthProvider options={{ mode: manifest() }}>`. */
export interface SolidManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

/** Values accepted by the provider's `mode` option. */
export type SolidConsentMode = SolidManifestMode | HostedMode | ConsentTesting;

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
			hint = ` Add consentManifest() from @inth/solid/vite to vite.config.ts and set ${VITE_PROJECT_URL_ENV}, or pass \`projectUrl\` in the InthProvider options.`;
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

/**
 * Resolve the visitor's policy from `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session, falling back to
 * `/v1/consent/init` when a territory or wording cannot be answered from the
 * manifest table.
 *
 * Without options it uses the backend URL (and schema-3 manifest snapshot,
 * when bundled) that `consentManifest()` from `@inth/solid/vite` read
 * during the build. Without the plugin, pass `projectUrl` here or in the
 * `InthProvider` options; the provider throws when neither is set.
 *
 * @param options - Overrides for backend URL, territory, fetch and headers.
 * @returns A manifest mode descriptor for `mode`.
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): SolidManifestMode {
	const resolvedProjectUrl = options.projectUrl ?? builtProjectUrl;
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
	const result: SolidManifestMode = { ...options, type: 'manifest' };
	if (resolvedProjectUrl !== undefined) {
		result.projectUrl = resolvedProjectUrl;
	}
	if (snapshot) {
		result.snapshot = snapshot;
	}
	return result;
};

/** Whether `value` is a valid policies session `RuntimeContract` (`policies()`). */
export { isRuntimeContract };

/** Options for {@link resolveSessionContract}. @internal */
export interface ResolveSessionContractOptions {
	contract?: unknown;
	mode?: SolidConsentMode;
	projectUrl?: string;
	enabled?: boolean;
	consentSource?: unknown;
	overrides?: { country?: string; region?: string };
	headers?: Record<string, string>;
	fetch?: typeof globalThis.fetch;
	onIdentityTokenExpired?: PoliciesOptions['onIdentityTokenExpired'];
	testingContext?: TestingContractContext;
	initialInit?: V3InitOutput;
	pkg?: string;
	/** Set `false` to skip reading `@inth/sdk/generated` (used by server frameworks that pass their own). */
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

const makePolicies = (
	base: PoliciesOptions,
	onIdentityTokenExpired: PoliciesOptions['onIdentityTokenExpired']
): RuntimeContract => {
	if (onIdentityTokenExpired) {
		return policies({ ...base, onIdentityTokenExpired });
	}
	return policies(base);
};

const resolveManifestContract = (
	manifestOptions: SolidManifestMode,
	resolvedProjectUrl: string | undefined,
	options: ResolveSessionContractOptions,
	pkg: string
): { contract: RuntimeContract; projectUrl: string } => {
	if (!resolvedProjectUrl) {
		throw missingProjectUrl('manifest', pkg);
	}
	const territory = resolveManifestTerritory(manifestOptions);
	const mergedHeaders =
		options.headers || manifestOptions.headers
			? { ...options.headers, ...manifestOptions.headers }
			: undefined;
	const manifestTransportOptions: Parameters<
		typeof createManifestTransport
	>[0] = {
		backendURL: resolvedProjectUrl,
		fetch: (manifestOptions.fetch ?? options.fetch) as FetchLike | undefined,
		headers: mergedHeaders,
		sdkPackage: pkg,
	};
	if (manifestOptions.snapshot) {
		manifestTransportOptions.snapshot = manifestOptions.snapshot;
	}
	if (territory !== undefined) {
		manifestTransportOptions.territory = territory;
	}
	const transport = wrapInitialInit(
		createManifestTransport(manifestTransportOptions),
		options.initialInit
	);
	return {
		contract: makePolicies({ transport }, options.onIdentityTokenExpired),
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
				sdkPackage: pkg,
			}),
			options.initialInit
		);
		return {
			contract: makePolicies({ transport }, options.onIdentityTokenExpired),
			projectUrl: resolvedProjectUrl,
		};
	}
	return {
		contract: makePolicies(
			{ backendURL: resolvedProjectUrl },
			options.onIdentityTokenExpired
		),
		projectUrl: resolvedProjectUrl,
	};
};

/**
 * Turns the provider's options into the policies session `RuntimeContract`
 * and resolved `projectUrl`.
 *
 * @throws {Error} When `contract` is invalid or `projectUrl` is missing when required.
 * @internal
 */
export const resolveSessionContract = function resolveSessionContract(
	options: ResolveSessionContractOptions
): { contract: RuntimeContract; projectUrl: string | undefined } {
	const pkg = options.pkg ?? '@inth/solid';
	const { contract, mode, onIdentityTokenExpired } = options;

	if (contract !== undefined) {
		if (isRuntimeContract(contract)) {
			const fallbackUrl =
				options.projectUrl ??
				generatedFallbackUrl(options.useGeneratedProjectUrl);
			return { contract, projectUrl: fallbackUrl };
		}
		throw new Error(
			`${pkg}: invalid \`contract\` option ${JSON.stringify(contract)}. Pass \`policies()\` from "@inth/solid".`
		);
	}

	if (mode && mode.type === 'testing') {
		if (typeof mode.sessionContract !== 'function') {
			throw new Error(
				`${pkg}: testing() mode is missing its session contract builder. Import testing() from "@inth/solid/testing".`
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
			contract: makePolicies({}, onIdentityTokenExpired),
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
