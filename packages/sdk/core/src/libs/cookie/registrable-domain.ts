/**
 * @packageDocumentation
 * The root domain from the Public Suffix List, for code that has no browser
 * to ask. Its own module so browser bundles, which ask the browser with
 * `getRootDomain`, do not carry the list.
 */

import { getDomain } from 'tldts';

import { rootDomainOf } from './resolve-cookie-domain';

/**
 * The domain a browser lets `hostname` share a cookie on, with a leading
 * dot: `.example.co.uk` for `app.example.co.uk`, `.my-app.vercel.app` for
 * `my-app.vercel.app`. Includes the list's private section (`vercel.app`,
 * `github.io`), as browsers do. A host with no registrable domain, such as
 * `localhost` or an IP address, gets {@link rootDomainOf}.
 *
 * @param hostname - A hostname without a port.
 *
 * @internal
 */
export const registrableRootDomainOf = function registrableRootDomainOf(
	hostname: string
): string {
	const domain = getDomain(hostname, { allowPrivateDomains: true });
	return domain ? `.${domain}` : rootDomainOf(hostname);
};
