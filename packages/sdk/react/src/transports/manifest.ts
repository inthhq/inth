/**
 * Manifest mode for `@inth/react`: resolves `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session (`createManifestTransport`),
 * falling back to `/v1/consent/init` when a territory or wording cannot be
 * answered from the manifest table.
 */
import { projectUrl as builtProjectUrl } from '@inth/sdk/generated';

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
}

/** Serializable manifest mode descriptor consumed by `InthProvider`. */
export interface ReactManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

/** Alias kept for consumers typing the return value of `manifest()`. */
export type BrowserManifestModeFactory = ReactManifestMode;

/**
 * Resolve the visitor's policy from `/v1/consent/manifest` and
 * `/v1/consent/wording` with fallback to `/v1/consent/init`.
 *
 * Defaults `projectUrl` to the URL `@inth/sdk/generated` carries from the
 * build plugin when omitted.
 */
export const manifest = function manifest(
	options: ManifestModeOptions = {}
): ReactManifestMode {
	const projectUrl = options.projectUrl ?? builtProjectUrl;
	return projectUrl === undefined
		? { ...options, type: 'manifest' }
		: { ...options, projectUrl, type: 'manifest' };
};
