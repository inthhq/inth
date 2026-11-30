/**
 * `@inth/astro/testing` — run the policies consent flow in tests with no
 * backend.
 *
 * Pass `mode: testing()` to the `inth()` integration. It needs no
 * `projectUrl`. The server and the browser resolve default policies in memory
 * with no network requests; set `territory` (or `country` and `region`) to
 * pick a place:
 *
 * - `'DE'`, any other EEA country, `'GB'`, or omitted: opt-in choice banner.
 * - `'DE'` with `iab` configured, or `testing({ iab: true })`: IAB TCF banner.
 * - `'US-CA'` (or `{ country: 'US', region: 'CA' }`): opt-out notice and
 *   persistent "Your Privacy Choices" link.
 * - `'JP'`: exempt, no banner.
 *
 * Throws in production builds.
 *
 * @example
 * ```ts
 * // astro.config.mjs, in a test build
 * import inth from '@inth/astro';
 * import { testing } from '@inth/astro/testing';
 *
 * export default defineConfig({
 *   integrations: [inth({ mode: testing() })],
 * });
 * ```
 *
 * @packageDocumentation
 */
import type { AllConsentNames } from '@inth/sdk/engine';
import type { SessionTestingPresentation } from '@inth/sdk/testing';

/** Options for {@link testing} in `@inth/astro/testing`. */
export interface AstroTestingModeOptions {
	/** Territory code (such as `'DE'`, `'US-CA'`, `'JP'`), or `null` for default. */
	territory?: string | null;
	/** Shorthand country code combined with optional `region` into a territory code. */
	country?: string;
	/** Shorthand region code combined with `country` (e.g. `country: 'US', region: 'CA'`). */
	region?: string;
	/** Enable the IAB TCF adapter for EU/GB territories. */
	iab?: boolean;
	/** Limit offered services to these purposes. */
	purposes?: readonly AllConsentNames[];
	/** Optional policy presentation overrides (such as `{ block: true }`). */
	presentation?: SessionTestingPresentation;
}

/** Plain data returned by {@link testing}. */
export interface AstroTestingMode extends AstroTestingModeOptions {
	readonly type: 'testing';
}

const combineTerritory = function combineTerritory(
	country?: string | null,
	region?: string | null
): string | null {
	if (!country) {
		return null;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

/**
 * A `mode` for tests that resolves default policies in memory with no network
 * requests. Plain data, so the integration can serialize it into the page.
 * Throws in production builds.
 */
export const testing = function testing(
	options: AstroTestingModeOptions = {}
): AstroTestingMode {
	const territory =
		options.territory === undefined
			? combineTerritory(options.country, options.region)
			: options.territory;
	return {
		...options,
		territory,
		type: 'testing',
	};
};
