/**
 * Property normalisation shared by `/v1` transports and the schema-3 session.
 *
 * @internal
 */

import {
	V1_PROPERTY_MAX_LENGTH,
	V1_PROPERTY_PATTERN,
} from '@inth/sdk-schema/types';

import type { StorageConfig } from './cookie/cookie.model';
import {
	cookieDomainsOf,
	resolveCookieDomain,
} from './cookie/resolve-cookie-domain';

/**
 * A host name or app ID as a property: lowercase, less one trailing dot.
 * `undefined` when the result is not a property the backend accepts, such
 * as a URL or an IPv6 address.
 */
export const toProperty = (host: string): string | undefined => {
	const property = host.toLowerCase().replace(/\.$/u, '');
	return property.length <= V1_PROPERTY_MAX_LENGTH &&
		V1_PROPERTY_PATTERN.test(property)
		? property
		: undefined;
};

const UNSAFE_HOST_CHARACTER = /[\s/\\?#@]/u;

/** Extracts the bare hostname (without port) from a `Host` header value. */
export const hostnameFromHostHeader = function hostnameFromHostHeader(
	host: string | undefined
): string | undefined {
	const trimmed = host?.trim();
	if (!trimmed || UNSAFE_HOST_CHARACTER.test(trimmed)) {
		return undefined;
	}
	try {
		return new URL(`http://${trimmed}`).hostname || undefined;
	} catch {
		return undefined;
	}
};

export interface ResolvePropertyOptions {
	/** Explicit property override (`null` for project-wide); always wins. */
	property?: string | null;
	/** Page hostname (without port). */
	hostname?: string;
	/** Shared cookie domain (e.g. `example.com` or `.example.com`). */
	sharedProperty?: string;
	/** Site storage config (`crossSubdomain` / `defaultDomain`). */
	storageConfig?: StorageConfig;
	/**
	 * The root domain `crossSubdomain` shares for a host. Defaults to asking
	 * the browser for the page's own host; a server passes one that knows the
	 * public suffixes, so both pick `example.co.uk` for `app.example.co.uk`.
	 */
	rootDomainOf?: (hostname: string) => string;
}

export interface ResolvedProperty {
	/** True when `property` defaulted to the page's own host (not shared, not explicit). */
	defaultedFromHost: boolean;
	/** The normalised property, or `null` when none can be resolved or `null` was given. */
	property: string | null;
	/** True when `property` resolved from a shared cookie domain covering the page's host. */
	sharedDomain: boolean;
}

/**
 * Resolves the property shared by the browser session and server first paint:
 * an explicit `property` (including `null`) wins; when a shared cookie domain
 * is configured via `sharedProperty` or `storageConfig` (`crossSubdomain` or
 * `defaultDomain`) and the page's host is that domain or under it, returns
 * that domain; otherwise defaults to the normalised page host, or `null`.
 */
export const resolveProperty = function resolveProperty(
	options: ResolvePropertyOptions
): ResolvedProperty {
	if (options.property !== undefined) {
		return {
			defaultedFromHost: false,
			property: options.property,
			sharedDomain: false,
		};
	}
	const { hostname } = options;
	if (!hostname) {
		return { defaultedFromHost: false, property: null, sharedDomain: false };
	}
	const hostProperty = toProperty(hostname);
	if (hostProperty === undefined) {
		return { defaultedFromHost: false, property: null, sharedDomain: false };
	}
	const rawShared =
		options.sharedProperty === undefined
			? resolveCookieDomain(
					options.storageConfig,
					hostProperty,
					options.rootDomainOf
				)
			: options.sharedProperty;
	const trimmed = rawShared.trim();
	if (trimmed !== '') {
		const candidate = toProperty(
			trimmed.startsWith('.') ? trimmed.slice(1) : trimmed
		);
		const canShare =
			cookieDomainsOf(hostProperty).length > 0 ||
			options.sharedProperty !== undefined ||
			Boolean(options.storageConfig?.defaultDomain);
		if (
			canShare &&
			candidate !== undefined &&
			(hostProperty === candidate || hostProperty.endsWith(`.${candidate}`))
		) {
			return {
				defaultedFromHost: false,
				property: candidate,
				sharedDomain: true,
			};
		}
	}
	return {
		defaultedFromHost: true,
		property: hostProperty,
		sharedDomain: false,
	};
};

/**
 * The shared cookie domain `config` configures for `hostname` (or the current
 * browser host), normalised as a property, or `undefined` when no shared
 * domain applies.
 */
export const sharedPropertyForConfig = function sharedPropertyForConfig(
	config?: StorageConfig,
	hostname?: string
): string | undefined {
	if (!config?.crossSubdomain && !config?.defaultDomain) {
		return undefined;
	}
	const host =
		hostname ??
		(typeof window === 'undefined' ? undefined : window.location?.hostname);
	const resolved = resolveProperty({ hostname: host, storageConfig: config });
	return resolved.sharedDomain && resolved.property !== null
		? resolved.property
		: undefined;
};
