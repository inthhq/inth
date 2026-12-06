/**
 * @packageDocumentation
 * Domain and configuration utilities for cookie storage.
 */

import type { StorageConfig } from './cookie.model';
import { readCookieValueFromHeader } from './read-cookie-value-from-header';

/**
 * The domains a cookie for `hostname` can be scoped to: the host and every
 * parent domain of it with at least two labels, as in `a.app.example.com`,
 * `app.example.com`, `example.com`. None for `localhost`, another
 * single-label host, or an IP address, which take host-only cookies.
 *
 * @param hostname - A hostname without a port.
 * @returns The domains, longest first.
 *
 * @internal
 */
export const cookieDomainsOf = function cookieDomainsOf(
	hostname: string
): string[] {
	if (
		!hostname.includes('.') ||
		/^[\d.]+$/u.test(hostname) ||
		hostname.includes(':')
	) {
		return [];
	}
	const labels = hostname.split('.');
	return labels.slice(0, -1).map((_, index) => labels.slice(index).join('.'));
};

/**
 * The root domain for a hostname without a browser to ask: the hostname
 * itself when it takes host-only cookies, else the last two labels with a
 * leading dot. It knows no public suffixes, so `app.example.co.uk` gets
 * `.co.uk`; in a browser {@link getRootDomain} asks the cookie jar instead.
 *
 * @param hostname - A hostname without a port.
 * @returns Root domain, e.g. `.example.com` for `app.example.com`.
 *
 * @internal
 */
export const rootDomainOf = function rootDomainOf(hostname: string): string {
	const root = cookieDomainsOf(hostname).at(-1);
	return root === undefined ? hostname : `.${root}`;
};

const probedRootDomains = new Map<string, string>();

/**
 * The broadest domain this page can set a cookie on. Browsers refuse a
 * cookie on a public suffix (`co.uk`, `com.au`, `vercel.app`,
 * `github.io`), so each parent domain is tried from the shortest up, with
 * a test cookie that is expired again at once. The test cookie's name is
 * new each time, so it cannot replace a cookie the page already has.
 * `undefined` when the page can set none, such as when cookies are blocked.
 */
const probeRootDomain = function probeRootDomain(
	hostname: string
): string | undefined {
	const known = probedRootDomains.get(hostname);
	if (known !== undefined) {
		return known;
	}
	const name = `inth-domain-probe-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
	for (const candidate of cookieDomainsOf(hostname).reverse()) {
		const domain = `.${candidate}`;
		try {
			document.cookie = `${name}=1; path=/; domain=${domain}; SameSite=Lax`;
			const held = readCookieValueFromHeader(document.cookie, name) === '1';
			document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=${domain}`;
			if (held) {
				probedRootDomains.set(hostname, domain);
				return domain;
			}
		} catch {
			return undefined;
		}
	}
	return undefined;
};

/**
 * Gets the root domain for cross-subdomain cookies.
 *
 * @returns Root domain with leading dot (e.g., '.example.com')
 *
 * @remarks
 * Use this helper to enable consent sharing across all subdomains.
 * For example, if you want consent on app.example.com to apply to www.example.com.
 *
 * In a browser, this is the registrable domain the browser accepts, so
 * `app.example.co.uk` gets `.example.co.uk` and `my-app.vercel.app` gets
 * `.my-app.vercel.app`. The first call sets and removes a test cookie.
 *
 * @example
 * ```typescript
 * // Enable cross-subdomain consent
 * createPersistence({ kernel, storageConfig: { defaultDomain: getRootDomain() } });
 * ```
 *
 * @public
 */
export const getRootDomain = function getRootDomain(): string {
	if (typeof window === 'undefined') {
		return '';
	}
	const { hostname } = window.location;
	return (
		(typeof document === 'undefined' ? undefined : probeRootDomain(hostname)) ??
		rootDomainOf(hostname.replace(/\.$/u, ''))
	);
};

/**
 * {@link getRootDomain} when `hostname` is this page's host, else
 * {@link rootDomainOf}. `hostname` may be lowercased and lack the page
 * host's trailing dot, as a property is.
 *
 * @internal
 */
export const pageRootDomainOf = function pageRootDomainOf(
	hostname: string
): string {
	const page =
		typeof window === 'undefined' ? undefined : window.location?.hostname;
	return page !== undefined &&
		page.toLowerCase().replace(/\.$/u, '') ===
			hostname.toLowerCase().replace(/\.$/u, '')
		? getRootDomain()
		: rootDomainOf(hostname);
};

/**
 * The `domain` attribute for a cookie written or deleted under `config`:
 * the root domain with `crossSubdomain`, else `defaultDomain`, else `''`
 * (host-only).
 *
 * @param hostname - The host to resolve for; the page's host when omitted.
 * @param rootOf - How to find a host's root domain. A server passes one
 * that knows the public suffixes, since it cannot ask a browser.
 *
 * @internal
 */
export const resolveCookieDomain = function resolveCookieDomain(
	config?: StorageConfig,
	hostname?: string,
	rootOf: (hostname: string) => string = pageRootDomainOf
): string {
	if (config?.crossSubdomain) {
		return hostname === undefined ? getRootDomain() : rootOf(hostname);
	}
	return config?.defaultDomain ?? '';
};
