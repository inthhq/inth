/**
 * Manifest mode for the browser SDK: resolves `/v1/consent/manifest` and
 * `/v1/consent/wording` on the policies session (`createManifestTransport`),
 * falling back to `/v1/consent/init` when a territory or wording cannot be
 * answered from the manifest table.
 */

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

/** Serializable manifest mode descriptor consumed by `init()` and `createConsentClient()`. */
export interface BrowserManifestMode extends ManifestModeOptions {
	readonly type: 'manifest';
}

/**
 * Resolve the visitor's policy from `/v1/consent/manifest` and
 * `/v1/consent/wording` with fallback to `/v1/consent/init`.
 */
export const manifest = function manifest<
	Options extends ManifestModeOptions = ManifestModeOptions,
>(
	// Generic so a `projectUrl` given here is known to the client's option
	// types, which then need no second `projectUrl` beside `mode`.
	options: Options = {} as Options
): BrowserManifestMode & Options {
	return { ...options, type: 'manifest' };
};
