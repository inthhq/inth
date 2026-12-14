/**
 * How a page turns the serialized mode into the policies session contract its
 * runtime uses.
 *
 * @internal
 */

import type { RuntimeContract } from '@inth/sdk/runtime';
import {
	createManifestTransport,
	createV2Transport,
	policies,
} from '@inth/sdk/session';
import type {
	ManifestTransportOptions,
	PoliciesOptions,
	V2Transport,
} from '@inth/sdk/session';

import type {
	AstroServerConfig,
	InthResolvedOptions,
} from './inth-options.model';

/** The options a contract resolver reads. */
export type TransportOptions = Pick<
	InthResolvedOptions,
	'consentCategories' | 'i18n' | 'iab' | 'mode' | 'projectUrl' | 'routePrefix'
>;

/**
 * Turns the resolved integration options into the policies session contract
 * passed to `createSessionRuntimeWith`.
 *
 * @internal
 */
export type ResolveTransport = (
	options: TransportOptions,
	serverConfig?: AstroServerConfig
) => RuntimeContract;

/**
 * The server render's `/init` answer, so the session's first `/init` needs
 * no request when it asks the same question, and its envelope, whose hash
 * the session reuses for the same envelope.
 */
const withServerInitOf = function withServerInitOf(
	sessionOptions: PoliciesOptions,
	serverConfig: AstroServerConfig | undefined
): PoliciesOptions {
	const paint = serverConfig?.initialFirstPaint;
	if (!paint?.init && !paint?.surface) {
		return sessionOptions;
	}
	const withPaint = { ...sessionOptions };
	if (paint.init) {
		withPaint.serverInit = paint.init;
	}
	if (paint.surface) {
		withPaint.serverEnvelope = paint.surface.envelope;
	}
	return withPaint;
};

const territoryFromInputs = function territoryFromInputs(
	country?: string | null,
	region?: string | null
): string | null | undefined {
	if (!country) {
		return undefined;
	}
	const upper = country.toUpperCase();
	return region ? `${upper}-${region.toUpperCase()}` : upper;
};

/**
 * `testing()`: resolve default policies in memory in the browser with no
 * network requests. The testing transport loads lazily on first call and
 * throws in production builds.
 *
 * @internal
 */
export const testingTransport: ResolveTransport = (options, serverConfig) => {
	const mode = options.mode.type === 'testing' ? options.mode : undefined;
	const iab =
		mode?.iab ??
		(options.iab !== false &&
			options.iab?.enabled !== false &&
			Boolean(options.iab));
	const territory =
		mode?.territory !== undefined && mode.territory !== null
			? mode.territory
			: (serverConfig?.territory ??
				territoryFromInputs(mode?.country, mode?.region) ??
				null);
	const purposes = mode?.purposes ?? options.consentCategories;
	let loading: Promise<V2Transport> | undefined;
	let loaded: V2Transport | undefined;
	let hasTerritoryOverride = false;
	let pendingTerritory: string | null | undefined;
	const load = (): Promise<V2Transport> => {
		loading ??= (async () => {
			try {
				const { assertNotProduction, createSessionTestingTransport } =
					await import('./create-testing-mode');
				assertNotProduction('@inth/astro/testing');
				const inner = createSessionTestingTransport({
					iab,
					presentation: mode?.presentation,
					purposes,
					territory,
				});
				if (hasTerritoryOverride) {
					inner.setTerritory?.(pendingTerritory);
				}
				loaded = inner;
				return inner;
			} catch (error) {
				loading = undefined;
				throw error;
			}
		})();
		return loading;
	};
	const transport: V2Transport = {
		async commands(batch) {
			return (await load()).commands(batch);
		},
		async init(query) {
			return (await load()).init(query);
		},
		setTerritory(nextTerritory) {
			hasTerritoryOverride = true;
			pendingTerritory = nextTerritory;
			loaded?.setTerritory?.(nextTerritory);
		},
		async state(request) {
			return (await load()).state(request);
		},
	};
	const sessionOptions: PoliciesOptions = { transport };
	if (options.i18n?.locale) {
		sessionOptions.language = options.i18n.locale;
	}
	return policies(sessionOptions);
};

const manifestTerritoryOf = (
	mode: Extract<TransportOptions['mode'], { type: 'manifest' }> | undefined,
	serverConfig: AstroServerConfig | undefined
): string | null | undefined => {
	if (mode?.territory !== undefined) {
		return mode.territory;
	}
	return serverConfig?.territory;
};

/**
 * The manifest transport options the browser builds from its options.
 *
 * @internal
 */
export const buildAstroManifestOptions = (
	options: TransportOptions,
	serverConfig: AstroServerConfig | undefined
): ManifestTransportOptions | undefined => {
	const mode = options.mode.type === 'manifest' ? options.mode : undefined;
	const projectUrl = mode?.projectUrl ?? options.projectUrl;
	if (projectUrl === undefined && !options.routePrefix && !mode?.manifestUrl) {
		return undefined;
	}
	const territory = manifestTerritoryOf(mode, serverConfig);
	const manifestOptions: ManifestTransportOptions = {
		backendURL: projectUrl ?? options.routePrefix ?? '',
		headers: mode?.headers,
		sdkPackage: '@inth/astro',
	};
	if (options.routePrefix !== undefined) {
		manifestOptions.manifestBaseURL = options.routePrefix;
		manifestOptions.initBaseURL = options.routePrefix;
	}
	if (mode?.manifestUrl !== undefined) {
		manifestOptions.manifestUrl = mode.manifestUrl;
	}
	if (territory !== undefined) {
		manifestOptions.territory = territory;
	}
	return manifestOptions;
};

/**
 * `manifest()`: resolve `/v1/consent/manifest` and `/v1/consent/wording`
 * through `createManifestTransport`, falling back to `/v1/consent/init`.
 *
 * @internal
 */
export const manifestTransport: ResolveTransport = (options, serverConfig) => {
	const language = options.i18n?.locale;
	const manifestOptions = buildAstroManifestOptions(options, serverConfig);
	if (!manifestOptions) {
		return policies(language ? { language } : undefined);
	}
	const transport =
		manifestOptions.territory === undefined &&
		manifestOptions.manifestUrl === undefined
			? createV2Transport({
					backendURL: manifestOptions.backendURL,
					headers: manifestOptions.headers,
					initBaseURL: manifestOptions.initBaseURL,
					sdkMode: 'manifest',
					sdkPackage: '@inth/astro',
				})
			: createManifestTransport(manifestOptions);
	const sessionOptions: PoliciesOptions = {
		transport,
	};
	if (language) {
		sessionOptions.language = language;
	}
	return policies(withServerInitOf(sessionOptions, serverConfig));
};

/**
 * `hosted()`: ask `${projectUrl}/v1/consent/init`, `/v1/consent/state`, and
 * `/v1/consent/commands` directly.
 *
 * @internal
 */
export const hostedTransport: ResolveTransport = (options, serverConfig) => {
	const sessionOptions: PoliciesOptions = {};
	if (options.projectUrl) {
		sessionOptions.backendURL = options.projectUrl;
	}
	if (options.i18n?.locale) {
		sessionOptions.language = options.i18n.locale;
	}
	return policies(withServerInitOf(sessionOptions, serverConfig));
};
