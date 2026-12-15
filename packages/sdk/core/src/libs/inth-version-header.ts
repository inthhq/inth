import { appendSearchParams } from '@inth/sdk-schema/types';

import { version } from '../version';

const FALLBACK_ORIGIN = 'https://inth.invalid';

/** Telemetry header naming the SDK version on requests to the Inth backend. */
export const INTH_VERSION_HEADER = 'x-inth-version';

/** Version header record sent on requests to the Inth backend. */
export const inthVersionHeaders = (): Record<string, string> => ({
	[INTH_VERSION_HEADER]: version,
});

/**
 * Version header for `GET /v1/consent/init`: sent from server runtimes and
 * same-origin browser requests, but omitted on cross-origin browser `GET`
 * requests so they remain CORS simple requests without an `OPTIONS` preflight.
 */
export const initVersionHeaders = function initVersionHeaders(
	requestUrl: string
): Record<string, string> {
	if (typeof window === 'undefined' || !window.location?.origin) {
		return inthVersionHeaders();
	}
	try {
		const base =
			(typeof document !== 'undefined' && document.baseURI) ||
			window.location.origin;
		return new URL(requestUrl, base).origin === window.location.origin
			? inthVersionHeaders()
			: {};
	} catch {
		return {};
	}
};

export type InitMode = 'hosted' | 'manifest' | 'proxy';

/** Runtime package labels may include an entry point such as /headless. */
export const sdkIdentity = (pkg?: string, sdkVersion = version): string => {
	const name =
		pkg?.match(/^@inth\/[a-z][a-z0-9-]*(?=\/|$)/u)?.[0] ?? '@inth/sdk';
	return `${name}@${sdkVersion}`;
};

/** @internal */
export const sdkHeaders = (
	pkg: string | undefined,
	mode: InitMode,
	sdkVersion = version
) => ({
	'x-inth-sdk': `${sdkIdentity(pkg, sdkVersion)}; mode=${mode}`,
});

/**
 * Add telemetry only to the outgoing init, never to manifest or prefetch keys.
 * @internal
 */
export const identifyInit = (
	url: string,
	pkg?: string,
	mode?: InitMode,
	sdkVersion = version
): {
	url: string;
	headers: Record<string, string>;
} => {
	const headers = initVersionHeaders(url);
	if (headers[INTH_VERSION_HEADER]) {
		const proxy = url.startsWith('/') || typeof window !== 'undefined';
		return {
			headers: {
				...headers,
				...sdkHeaders(pkg, mode ?? (proxy ? 'proxy' : 'hosted'), sdkVersion),
			},
			url,
		};
	}
	const query = new URLSearchParams();
	query.set('sdk', sdkIdentity(pkg, sdkVersion));
	query.set('mode', mode ?? 'hosted');
	return { headers, url: appendSearchParams(url, query) };
};

/**
 * Whether `requestUrl` targets the same origin as `backendUrl` (or a
 * same-origin relative path). Keeps custom cross-origin CDN manifest fetches
 * free of `x-inth-version` so static hosts without CORS preflight support for
 * the header still answer simple GET requests.
 */
export const isBackendManifestUrl = function isBackendManifestUrl(
	requestUrl: string,
	backendUrl: string | undefined
): boolean {
	if (requestUrl.startsWith('/') && !requestUrl.startsWith('//')) {
		return true;
	}
	if (backendUrl === undefined) {
		return false;
	}
	try {
		const base =
			typeof location !== 'undefined' && location?.origin
				? location.origin
				: FALLBACK_ORIGIN;
		return (
			new URL(requestUrl, base).origin === new URL(backendUrl, base).origin
		);
	} catch {
		return false;
	}
};
