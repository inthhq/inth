/**
 * Build-time manifest fetch policy and option types.
 *
 * @packageDocumentation
 * @internal
 */
import type { ConsentManifest } from '@inth/sdk-schema/types';
import type { V3Manifest } from '@inth/sdk-schema/v3';

import {
	loadBuildBannerManifestWithTimeout,
	loadBuildManifestWithTimeout,
	loadBuildV3ManifestWithTimeout,
	resolveBuildManifestUrl,
} from '../build.api';
import type { PrefetchOptions } from '../libs/prefetch/prefetch.model';
import { buildSnapshotSkipReason } from '../server/server-mode.model';
import {
	assertManifestClaimedForBuild,
	isKnownSandboxSource,
	rethrowIfUnclaimedOrExpired,
	verifySkippedBuildClaim,
} from './claim-probe';
import {
	describeFailure,
	hasBuildManifestSource,
	MANIFEST_BUILD_ERROR_ENV,
	resolveManifestBuildErrorMode,
} from './env';
import type {
	ManifestBuildErrorMode,
	ManifestBuildPolicy,
	ManifestBuildSource,
} from './env';

/**
 * What a failed fetch does under this policy. A best-effort fetch only
 * warns, as an explicit `'runtime'` would.
 */
const failureModeFor = (
	policy: ManifestBuildPolicy
): { explicit: boolean; mode: ManifestBuildErrorMode } =>
	policy.bestEffort
		? { explicit: true, mode: 'runtime' }
		: resolveManifestBuildErrorMode(
				policy.onBuildError,
				policy.label,
				policy.envSource
			);

/**
 * Applies the build policy to a missing backend URL, which counts as a
 * failed fetch: `'fail'` throws, an explicit `'runtime'` logs a notice, and
 * the dev default warns.
 */
const reportMissingSource = (
	policy: ManifestBuildPolicy,
	resolved: { explicit: boolean; mode: ManifestBuildErrorMode },
	envHint: string
): void => {
	const { command, label, logger } = policy;
	const missing = `no backend URL is set, so ${command === 'build' ? 'the build' : 'dev'} cannot fetch the consent manifest.${envHint}`;
	if (resolved.mode === 'fail') {
		throw new Error(
			`${label}: ${missing} Set \`${MANIFEST_BUILD_ERROR_ENV}=runtime\` (or \`onBuildError: 'runtime'\`) to ${command === 'build' ? 'build' : 'run dev'} without a snapshot.`
		);
	}
	if (resolved.explicit) {
		logger.info(
			`skipped the consent manifest fetch because no backend URL is set.${envHint}`
		);
		return;
	}
	logger.warn(
		`${missing} The server fetches it at runtime, or asks the backend's init.`
	);
};

/**
 * Applies the build policy to a failed fetch: a best-effort fetch warns
 * with its own message, `'fail'` throws, and `'runtime'` warns.
 */
const reportFetchFailure = (
	policy: ManifestBuildPolicy,
	resolved: { explicit: boolean; mode: ManifestBuildErrorMode },
	url: string,
	error: unknown
): void => {
	const { command, label, logger } = policy;
	const reason = describeFailure(error, label);
	if (policy.bestEffort) {
		logger.warn(policy.bestEffort(reason));
		return;
	}
	const failure = `could not fetch the consent manifest from ${url} during ${command === 'build' ? 'the build' : 'dev'} (${reason}).`;
	if (resolved.mode === 'fail') {
		throw new Error(
			`${label}: ${failure} Set \`${MANIFEST_BUILD_ERROR_ENV}=runtime\` (or \`onBuildError: 'runtime'\`) to ${command === 'build' ? 'deploy' : 'run dev'} with runtime fetching.${policy.failureHint ?? ''}`,
			{ cause: error }
		);
	}
	logger.warn(
		`${failure} The server fetches it at runtime instead, and asks the backend's init while it is unavailable.${
			resolved.explicit
				? ''
				: ` Set \`${MANIFEST_BUILD_ERROR_ENV}=fail\` (or \`onBuildError: 'fail'\`) to stop the build on this error.`
		}`
	);
};

/**
 * Applies the build policy around one manifest loader: `schema` picks the
 * URL (schema 2 asks for `manifestLevel`) and `load` fetches and validates.
 */
const loadUnderBuildPolicy = async <
	Manifest extends { unclaimed?: { expiresAt: string } },
>(
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy,
	schema: 2 | 3,
	load: (source: ManifestBuildSource, label: string) => Promise<Manifest>
): Promise<Manifest | undefined> => {
	const { label, logger } = policy;
	const { explicit, mode } = failureModeFor(policy);
	const skipReason = policy.skipReason ?? buildSnapshotSkipReason(policy.mode);
	if (skipReason) {
		await verifySkippedBuildClaim(source, policy);
		logger.info(`skipped the consent manifest fetch because ${skipReason}.`);
		return undefined;
	}
	const envHint = policy.envNames?.length
		? ` Pass projectUrl or set ${policy.envNames.join(' or ')}.`
		: '';
	const configured = source.manifestUrl ?? source.projectUrl;
	if (!configured) {
		reportMissingSource(policy, { explicit, mode }, envHint);
		return undefined;
	}
	if (!hasBuildManifestSource(source)) {
		if (explicit && mode === 'fail') {
			try {
				resolveBuildManifestUrl(source, label);
			} catch (error) {
				throw new Error(`${(error as Error).message}${envHint}`, {
					cause: error,
				});
			}
		}
		logger.info(
			`skipped the consent manifest fetch because ${JSON.stringify(configured)} is not an absolute http(s) URL, so the server fetches the policy at runtime.`
		);
		return undefined;
	}
	const url = resolveBuildManifestUrl(source, label, schema);
	try {
		const manifest = await load(source, label);
		assertManifestClaimedForBuild(manifest, policy);
		return manifest;
	} catch (error) {
		rethrowIfUnclaimedOrExpired(
			error,
			policy,
			isKnownSandboxSource(
				[url, source.projectUrl],
				policy.projectRoot ?? policy.envSource?.root
			)
		);
		reportFetchFailure(policy, { explicit, mode }, url, error);
		return undefined;
	}
};

/**
 * Loads the snapshot a framework integration bundles, following one policy
 * in every framework:
 *
 * - The fetch waits at most 10 seconds.
 * - When it fails, `onBuildError` decides: `'runtime'` (the default)
 *   warns and returns `undefined` so the server fetches the policy at
 *   runtime, and asks the backend's `/v1/consent/init` when that fails too. `'fail'`
 *   throws. `INTH_ON_BUILD_ERROR` overrides the option.
 * - A missing backend URL counts as a failed fetch: `'fail'` throws, the
 *   default warns, and an explicit `'runtime'` skips with a notice.
 * - A framework `skipReason` skips the fetch. So does a relative or
 *   non-http(s) URL, unless `onBuildError` is explicitly `'fail'`, which
 *   then throws.
 *
 * @param source - Manifest URL, or backend URL whose `/v1/consent/manifest` is read.
 * @param policy - Command, label, logger, `onBuildError` and skip reason.
 * @returns The deployment's manifest, or `undefined` to fetch at runtime.
 * @throws {Error} When the fetch fails in `'fail'` mode, or `onBuildError`
 * or `INTH_ON_BUILD_ERROR` has an unknown value.
 * @internal
 */
export const loadManifestForBuild = (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<ConsentManifest | undefined> =>
	loadUnderBuildPolicy(source, policy, 2, loadBuildManifestWithTimeout);

/**
 * {@link loadManifestForBuild} for the schema-3 manifest (`V3Manifest`)
 * that the server render (`firstPaintForRequest`) and the policies consent
 * route read. The request leaves out `manifestLevel`, which asks for
 * schema 2.
 * @internal
 */
export const loadV3ManifestForBuild = (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<V3Manifest | undefined> =>
	loadUnderBuildPolicy(source, policy, 3, loadBuildV3ManifestWithTimeout);

/**
 * {@link loadManifestForBuild} for build-time static banners: accepts schema 3
 * (`V3Manifest`) and falls back to schema 2 (`ConsentManifest`).
 * @internal
 */
export const loadBannerManifestForBuild = (
	source: ManifestBuildSource,
	policy: ManifestBuildPolicy
): Promise<V3Manifest | ConsentManifest | undefined> =>
	loadUnderBuildPolicy(source, policy, 3, loadBuildBannerManifestWithTimeout);

/** Options every build integration takes. */
export interface ManifestBuildOptions {
	/**
	 * Absolute backend base URL. The build appends `/v1/consent/manifest`. Framework
	 * integrations read their public backend URL variable when it is unset.
	 */
	projectUrl?: string;
	/**
	 * What a failed manifest fetch does. `'runtime'` (the default) logs a
	 * warning, and the server fetches the policy at runtime, asking the
	 * backend's `/v1/consent/init` while the manifest is unavailable. `'fail'` stops
	 * the command. The `INTH_ON_BUILD_ERROR` environment variable
	 * overrides this option.
	 */
	onBuildError?: ManifestBuildErrorMode;
	/**
	 * Fetch implementation for the manifest request.
	 * @internal
	 */
	fetch?: typeof globalThis.fetch;
}

/** Options of the `consentManifest()` Vite plugins. */
export interface ConsentManifestPluginOptions extends ManifestBuildOptions {
	/**
	 * `'runtime'` never downloads a snapshot: `@inth/sdk/generated`
	 * exports `snapshot: undefined` and the app reads the manifest at
	 * runtime. Set it when the app's `manifest()` passes an absolute
	 * `manifestUrl` or `source: 'runtime'` (the modes `needsBuildSnapshot`
	 * in `@inth/sdk/server` says read none). Those discard the build's
	 * snapshot, but the bundle still imports it, so without this option the
	 * build fetches `${projectUrl}/v1/consent/manifest` and fails when that fetch
	 * fails.
	 *
	 * @default 'build'
	 */
	source?: 'build' | 'runtime';
	/**
	 * Adds an inline script to `index.html` that sends the `/v1/consent/init` request
	 * as the browser parses `<head>`, while the bundle downloads. The app's
	 * first `/v1/consent/init`, from the provider's default session or from
	 * `hosted()`, then uses that response instead of sending its own
	 * request. The default session sends no cookies with `/v1/consent/init`,
	 * so for a same-origin project URL it uses the response only when the
	 * script sets `credentials: 'omit'`.
	 *
	 * On by default. A production build that bundles the snapshot, as
	 * `manifest()` does, or sets `source: 'runtime'` leaves the script out,
	 * and so does a server-rendered app. The dev server can't tell which
	 * mode the app uses and always adds it, so a `manifest()` app sends one
	 * unused `/v1/consent/init` per page load in dev. Pass `false` to turn it off, or
	 * an object when the app sets `credentials`, a language override or
	 * `storageKey` on `hosted()` or the provider, or turns `journey` off, so
	 * the early request matches the one the app would send. The app never
	 * uses an early response sent with a country or region override or an
	 * `experiment`, so set `false` for those.
	 * Under a Content Security Policy, set Vite's `html.cspNonce` or allow
	 * the script's hash.
	 *
	 * @default true
	 */
	initPrefetch?: boolean | InitPrefetchOptions;
	/**
	 * Puts `@inth/react`'s stock banner in `index.html`, so it shows as soon
	 * as the `initPrefetch` request answers instead of after the app's
	 * JavaScript has run.
	 *
	 * `vite build` reads the manifest and renders the banner of its first
	 * choice policy, in the page's `<html lang>` (else English), hidden. The
	 * `/v1/consent/init` script then shows it when the answer names the same policy,
	 * language, branding and copy, and the visitor has no stored choice;
	 * otherwise the page removes it. `<ConsentBanner />` takes its place when
	 * it renders. A tap on it before then hides it and is recorded once the
	 * app has loaded.
	 *
	 * The banner's stylesheets move from the JavaScript into `index.html`
	 * for every page whose entry imports `ConsentBanner`, banner or not.
	 *
	 * Only a production build of a page whose entry imports `ConsentBanner`
	 * from `@inth/react` or `@inth/react` gets it, and only with the
	 * `initPrefetch` script. A failed manifest fetch leaves the banner out
	 * with a warning; it never fails the build. The build cannot read the
	 * provider's options, so set `false` when the app's banner differs from
	 * the stock one at first render: `i18n` messages, `legalLinks`, a
	 * `theme`, `components` slots, banner props, or a banner of its own.
	 *
	 * @default true
	 */
	staticBanner?: boolean;
}

/** Options of the inline `/v1/consent/init` script `initPrefetch` adds. */
export type InitPrefetchOptions = Pick<
	PrefetchOptions,
	'credentials' | 'experiment' | 'journey' | 'overrides' | 'storageKey'
>;
