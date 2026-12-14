/**
 * Policies session contract and mode resolution for `@inth/angular`.
 *
 * Every Angular app runs the policies session. `projectUrl` connects to the
 * hosted backend; `manifest()` resolves schema-3 `/v1/consent/manifest` and
 * `/v1/consent/wording` with fallback to `/v1/consent/init`; `testing()` runs
 * the in-memory schema-3 testing transport; `contract: policies({...})`
 * supplies session options such as `onIdentityTokenExpired`.
 *
 * @packageDocumentation
 */

import type { KernelOverrides } from '@inth/sdk/engine';
import type { HostedMode } from '@inth/sdk/modes';
import type { RuntimeContract } from '@inth/sdk/runtime';
import {
	assertRemovedOptionsAbsent as assertRemovedOptionsAbsentCore,
	createManifestTransport,
	isRuntimeContract,
	policies,
	resolveManifestTerritory,
} from '@inth/sdk/session';
import type { FetchLike, PoliciesOptions, ServerInit } from '@inth/sdk/session';
import type { SessionTestingTransportOptions } from '@inth/sdk/testing';

/** Options for {@link manifest}. */
export interface ManifestModeOptions {
	/** Project URL serving `/v1/consent/manifest` and `/v1/consent/wording`. */
	projectUrl?: string;
	/** Full schema-3 manifest URL (used by `createConsentRoute` and `provideInthServer`). */
	manifestUrl?: string;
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
}

/** Serializable manifest mode descriptor returned by {@link manifest}. */
export interface AngularManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

/** Options for `testing()` from `@inth/angular/testing`. */
export interface AngularTestingModeOptions extends SessionTestingTransportOptions {
	/** ISO 3166-1 alpha-2 country code (e.g. `'DE'`, `'US'`, `'JP'`). */
	country?: string;
	/** ISO 3166-2 region/subdivision code (e.g. `'CA'`). */
	region?: string;
}

/** Testing mode descriptor returned by `testing()` from `@inth/angular/testing`. */
export interface AngularTestingMode extends AngularTestingModeOptions {
	readonly type: 'testing';
	readonly sessionContract: (context?: {
		iab?: boolean;
		overrides?: KernelOverrides;
		persistence?: boolean;
		v3StorageKey?: string;
	}) => RuntimeContract & { readonly hasOwnBackend: true };
}

/** Modes `provideInth()` accepts. */
export type InthMode = HostedMode | AngularManifestMode | AngularTestingMode;

/**
 * Throws with the standard migration message if removed options
 * (`prefetch` or `userConsent`) are passed.
 *
 * @internal
 */
export const assertRemovedOptionsAbsent = function assertRemovedOptionsAbsent(
	options: unknown,
	pkg = '@inth/angular'
): void {
	assertRemovedOptionsAbsentCore(options, pkg);
};

/** Resolves the effective `projectUrl` from top-level options and `mode`. @internal */
export const resolveProjectUrl = function resolveProjectUrl(options: {
	projectUrl?: string;
	mode?: InthMode;
}): string | undefined {
	if (options.projectUrl !== undefined) {
		return options.projectUrl;
	}
	const { mode } = options;
	if (mode && 'projectUrl' in mode && typeof mode.projectUrl === 'string') {
		return mode.projectUrl;
	}
	return undefined;
};

/**
 * Resolves the policies session `RuntimeContract` for `provideInth()`.
 *
 * @internal
 */
export const resolveSessionContract = function resolveSessionContract(options: {
	contract?: RuntimeContract;
	mode?: InthMode;
	projectUrl?: string;
	overrides?: KernelOverrides;
	iab?: boolean;
	persistence?: boolean | object;
	storageKey?: string;
	enabled?: boolean;
	consentSource?: unknown;
	pkg?: string;
	/** The server render's `/init` answer, for the session's first `/init`. */
	serverInit?: ServerInit;
	/** The server render's envelope, whose hash the session reuses for the same envelope. */
	serverEnvelope?: unknown;
}): { contract: RuntimeContract; projectUrl: string | undefined } {
	const pkg = options.pkg ?? '@inth/angular';
	const projectUrl = resolveProjectUrl(options);
	const persistenceOff = options.persistence === false;
	const baseSessionOptions: PoliciesOptions = {};
	if (persistenceOff) {
		baseSessionOptions.cookie = null;
		baseSessionOptions.indexedDB = null;
		baseSessionOptions.locks = null;
		baseSessionOptions.storage = null;
	}
	if (options.storageKey) {
		baseSessionOptions.v3StorageKey = options.storageKey;
	}
	if (options.serverInit) {
		baseSessionOptions.serverInit = options.serverInit;
	}
	if (options.serverEnvelope !== undefined) {
		baseSessionOptions.serverEnvelope = options.serverEnvelope;
	}

	if (options.contract !== undefined) {
		if (!isRuntimeContract(options.contract)) {
			throw new Error(
				`${pkg}: invalid \`contract\` option. Pass policies() from "@inth/angular".`
			);
		}
		return { contract: options.contract, projectUrl };
	}

	const { mode } = options;
	if (mode?.type === 'testing') {
		return {
			contract: mode.sessionContract({
				iab: options.iab,
				persistence: !persistenceOff,
				v3StorageKey: options.storageKey,
			}),
			projectUrl,
		};
	}

	if (mode?.type === 'manifest' && projectUrl) {
		const territory = resolveManifestTerritory(mode);
		const manifestOptions: Parameters<typeof createManifestTransport>[0] = {
			backendURL: projectUrl,
			fetch: mode.fetch as FetchLike | undefined,
			headers: mode.headers,
			sdkPackage: '@inth/angular',
		};
		if (territory !== undefined) {
			manifestOptions.territory = territory;
		}
		const transport = createManifestTransport(manifestOptions);
		return {
			contract: policies({ ...baseSessionOptions, transport }),
			projectUrl,
		};
	}

	const contract = policies(baseSessionOptions);
	if (
		options.enabled !== false &&
		!options.consentSource &&
		!projectUrl &&
		!contract.hasOwnBackend
	) {
		throw new Error(
			`${pkg}: \`projectUrl\` is required. Set it to your Inth project URL, or use policies({ transport | policy | backendURL }) or testing() in tests.`
		);
	}
	return { contract, projectUrl };
};
